import { and, eq, getTableColumns, getTableName, inArray, is, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import { SQLiteTable } from 'drizzle-orm/sqlite-core'
import { ulid } from 'ulid'
import * as tables from '../../db/schema'
import type { ExportProgress } from '../../db/schema'
import type { UsageDatabase } from '../managed/usage-counts'
import { EXPORT_POLICY, EXPORTED_TABLES, exportRow } from './policy'
import { centralDirectory, concatBytes, entryBytes, type ZipRecord } from './zip'

/**
 * Whole-workspace exports (apps/docs/admin/export-data.md): a ZIP of every exported table as NDJSON, the stored files
 * and a manifest, written into blob storage as one object through a multipart upload.
 *
 * The work is done in steps so it fits a Worker's limits: a step claims the export (a lease, so two runners never work
 * on it at once), writes entries until `shouldYield()` says stop, then saves where it got to. Tables are read in pages
 * by `rowid` (no bound parameters beyond the cursor and limit); files are copied one at a time. Upload parts all have
 * the same size (R2 requires it), so the bytes after the last full part, and the list of entries for the central
 * directory, are kept in two small blobs between steps, named per step and lease so a step that dies half-way leaves
 * the saved state intact. The next step (the every-minute job) carries on from the saved state.
 *
 * Explicit imports and the database and storage as arguments, so tests/workspace-export.test.ts runs it on SQLite.
 */

// The format id keeps the project's former name: importers and older exports rely on it.
export const EXPORT_FORMAT = 'ticketer-workspace-export'
export const EXPORT_FORMAT_VERSION = 1
/** Finished archives are deleted this long after they were made. */
export const EXPORT_TTL_MS = 7 * 86_400_000
/** Upload part size: every part but the last has exactly this many bytes (R2: at least 5 MiB, all the same). */
export const EXPORT_PART_SIZE = 8 * 1024 * 1024
/** Failed steps in a row before an export gives up. */
export const EXPORT_MAX_ATTEMPTS = 5
/** An export that hasn't finished after this long is given up. */
export const EXPORT_GIVE_UP_MS = 3 * 86_400_000
/** Rows of finished, failed and expired exports are kept this long for the list. */
export const EXPORT_KEEP_ROWS_MS = 30 * 86_400_000

const PAGE_ROWS = 500
/** A table's NDJSON is split into numbered files past this many rows or bytes, so each entry fits in memory. */
const PART_ROWS = 5_000
const PART_BYTES = 4 * 1024 * 1024

/** The blob storage an export needs. Keys are stored pathnames (with the workspace prefix in managed mode). */
export interface ExportStore {
  get(key: string): Promise<Uint8Array | null>
  put(key: string, body: Uint8Array, contentType: string): Promise<void>
  del(keys: string[]): Promise<void>
  createMultipartUpload(key: string, contentType: string): Promise<string>
  uploadPart(
    key: string,
    uploadId: string,
    partNumber: number,
    body: Uint8Array,
  ): Promise<{ partNumber: number; etag: string }>
  completeMultipartUpload(key: string, uploadId: string, parts: { partNumber: number; etag: string }[]): Promise<void>
  abortMultipartUpload(key: string, uploadId: string): Promise<void>
}

export interface FileIndexEntry {
  /** Where it is in the archive, or null when the stored file was missing. */
  path: string | null
  kind: 'attachment' | 'avatar' | 'logo'
  /** The name it was uploaded with. */
  name: string
  contentType: string | null
  size: number
  /** Its pathname in storage, without the workspace prefix. */
  storedPath: string
  attachmentId?: number
  userId?: string
  ticketId?: number
  commentId?: number
  messageId?: number
  taskId?: number
  taskCommentId?: number
  conversationMessageId?: number
  missing?: true
}

type FileSource = 'attachments' | 'avatars' | 'logo'
const FILE_SOURCES: FileSource[] = ['attachments', 'avatars', 'logo']

/** Where a step got to. Saved in `workspace_exports.state`. */
interface ExportState {
  step: number
  startedAt: number
  phase: 'tables' | 'files' | 'finish'
  table: number
  cursor: number
  part: number
  rows: Record<string, number>
  tableFiles: Record<string, string[]>
  fileSource: number
  fileCursor: number
  files: number
  fileBytes: number
  missingFiles: number
  /** Bytes of the archive so far, pending ones included. */
  offset: number
  uploadId: string
  parts: { partNumber: number; etag: string }[]
  journalKey: string | null
  pendingKey: string | null
}

interface Journal {
  records: ZipRecord[]
  files: FileIndexEntry[]
}

type ExportRow = typeof tables.workspaceExports.$inferSelect

const tableByName = new Map<string, SQLiteTable>()
for (const value of Object.values(tables)) if (is(value, SQLiteTable)) tableByName.set(getTableName(value), value)

/** Every table in the schema, by SQL name (for the policy test). */
export function schemaTables() {
  return tableByName
}

/** Column types as the manifest describes them, so an importer can turn values back into SQLite's. */
function columnType(column: { columnType: string }) {
  switch (column.columnType) {
    case 'SQLiteTimestamp':
      return 'timestamp'
    case 'SQLiteBoolean':
      return 'boolean'
    case 'SQLiteTextJson':
    case 'SQLiteBlobJson':
      return 'json'
    case 'SQLiteReal':
      return 'real'
    case 'SQLiteInteger':
      return 'integer'
    default:
      return 'text'
  }
}

/** The columns of an exported table as they appear in its NDJSON rows. */
export function exportedColumns(name: string) {
  const table = tableByName.get(name)
  const policy = EXPORT_POLICY[name]
  if (!table || !policy?.export) return []
  return Object.values(getTableColumns(table))
    .filter((c) => !policy.omit?.includes(c.name))
    .map((c) => ({ name: c.name, type: columnType(c), ...(policy.redact?.includes(c.name) ? { redacted: true } : {}) }))
}

const initialProgress = (): ExportProgress => ({
  phase: 'queued',
  tablesDone: 0,
  tablesTotal: EXPORTED_TABLES.length,
  rows: 0,
  files: 0,
  bytes: 0,
})

/** `exports/<UTC timestamp>-<id>.zip` (prefixing for managed mode is the caller's). */
export function exportPathname(id: string, date: Date) {
  const stamp = date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')
  return `exports/${stamp}-${id}.zip`
}

/** The export in progress, if any; otherwise a new one, queued. `pathnameFor` turns the plain pathname into the stored key. */
export async function queueExport(
  database: UsageDatabase,
  input: {
    via: 'admin' | 'control'
    requestedById: string | null
    pathnameFor: (pathname: string) => string
    now?: number
  },
): Promise<{ row: ExportRow; created: boolean }> {
  const t = tables.workspaceExports
  const [active] = await database
    .select()
    .from(t)
    .where(inArray(t.status, ['queued', 'running']))
    .limit(1)
  if (active) return { row: active, created: false }
  const now = new Date(input.now ?? Date.now())
  const id = `exp_${ulid(now.getTime()).toLowerCase()}`
  const [row] = await database
    .insert(t)
    .values({
      id,
      status: 'queued',
      via: input.via,
      requestedById: input.requestedById,
      pathname: input.pathnameFor(exportPathname(id, now)),
      progress: initialProgress(),
      createdAt: now,
    })
    .returning()
  return { row: row!, created: true }
}

export interface StepOptions {
  database: UsageDatabase
  store: ExportStore
  exportId: string
  /** True once the step should save and stop. Checked between archive entries. */
  shouldYield: () => boolean
  /** How long the claim lasts: longer than the step may run. */
  leaseMs: number
  appVersion: string
  workspaceId: string | null
  now?: () => number
  partSize?: number
}

export type StepResult =
  | { ran: false; reason: 'not_found' | 'busy' | 'finished' }
  | { ran: true; status: 'running' | 'done' | 'failed'; progress: ExportProgress; error?: string }

/** Does one step of an export: claims it, writes entries until told to yield or done, and saves. */
export async function runExportStep(options: StepOptions): Promise<StepResult> {
  const t = tables.workspaceExports
  const now = options.now ?? Date.now
  const existing = await options.database
    .select({ status: t.status })
    .from(t)
    .where(eq(t.id, options.exportId))
    .limit(1)
  if (!existing[0]) return { ran: false, reason: 'not_found' }
  if (existing[0].status !== 'queued' && existing[0].status !== 'running') return { ran: false, reason: 'finished' }
  const leaseId = crypto.randomUUID()
  const claimedAt = now()
  const [row] = await options.database
    .update(t)
    .set({
      leaseId,
      leaseUntil: claimedAt + options.leaseMs,
      status: 'running',
      startedAt: sql`coalesce(${t.startedAt}, ${claimedAt})`,
    })
    .where(
      and(
        eq(t.id, options.exportId),
        inArray(t.status, ['queued', 'running']),
        or(isNull(t.leaseUntil), lt(t.leaseUntil, claimedAt)),
      ),
    )
    .returning()
  if (!row) return { ran: false, reason: 'busy' }
  const writer = new ExportWriter(options, row, leaseId)
  try {
    return await writer.run()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const attempts = row.attempts + 1
    if (attempts >= EXPORT_MAX_ATTEMPTS) {
      await failExport(options.database, options.store, row, `Stopped after ${attempts} failed attempts: ${message}`)
      return { ran: true, status: 'failed', progress: row.progress, error: message }
    }
    await options.database
      .update(t)
      .set({ attempts, error: message.slice(0, 500), leaseId: null, leaseUntil: null })
      .where(and(eq(t.id, row.id), eq(t.leaseId, leaseId)))
    return { ran: true, status: 'running', progress: row.progress, error: message }
  }
}

/** Marks an export failed and removes what it had written. */
async function failExport(database: UsageDatabase, store: ExportStore, row: ExportRow, error: string) {
  const state = row.state as ExportState | null
  if (state?.uploadId) await store.abortMultipartUpload(row.pathname, state.uploadId).catch(() => {})
  await store.del([state?.journalKey, state?.pendingKey].filter((k): k is string => !!k)).catch(() => {})
  await database
    .update(tables.workspaceExports)
    .set({
      status: 'failed',
      error: error.slice(0, 500),
      state: null,
      leaseId: null,
      leaseUntil: null,
      finishedAt: new Date(),
    })
    .where(eq(tables.workspaceExports.id, row.id))
}

const decoder = new TextDecoder()
const encoder = new TextEncoder()

class ExportWriter {
  private state!: ExportState
  private journal: Journal = { records: [], files: [] }
  private pending: Uint8Array[] = []
  private pendingLength = 0
  private readonly partSize: number

  constructor(
    private readonly options: StepOptions,
    private readonly row: ExportRow,
    private readonly leaseId: string,
  ) {
    this.partSize = options.partSize ?? EXPORT_PART_SIZE
  }

  private get db() {
    return this.options.database
  }

  private get store() {
    return this.options.store
  }

  async run(): Promise<StepResult> {
    await this.load()
    while (!this.options.shouldYield()) {
      if (this.state.phase === 'tables') await this.nextTablePart()
      else if (this.state.phase === 'files') await this.nextFile()
      else return this.finish()
    }
    return this.save()
  }

  private async load() {
    const saved = this.row.state as ExportState | null
    if (!saved) {
      this.state = {
        step: 0,
        startedAt: this.options.now?.() ?? Date.now(),
        phase: 'tables',
        table: 0,
        cursor: 0,
        part: 1,
        rows: {},
        tableFiles: {},
        fileSource: 0,
        fileCursor: 0,
        files: 0,
        fileBytes: 0,
        missingFiles: 0,
        offset: 0,
        uploadId: await this.store.createMultipartUpload(this.row.pathname, 'application/zip'),
        parts: [],
        journalKey: null,
        pendingKey: null,
      }
      return
    }
    this.state = structuredClone(saved)
    if (saved.journalKey) {
      const bytes = await this.store.get(saved.journalKey)
      if (!bytes) throw new Error('The export’s saved progress is missing')
      this.journal = JSON.parse(decoder.decode(bytes)) as Journal
    }
    if (saved.pendingKey) {
      const bytes = await this.store.get(saved.pendingKey)
      if (!bytes) throw new Error('The export’s saved progress is missing')
      this.pending = [bytes]
      this.pendingLength = bytes.length
    }
  }

  /** Appends bytes to the archive, uploading every full part. */
  private async write(bytes: Uint8Array) {
    this.pending.push(bytes)
    this.pendingLength += bytes.length
    this.state.offset += bytes.length
    if (this.pendingLength < this.partSize) return
    let buffer = concatBytes(this.pending)
    while (buffer.length >= this.partSize) {
      await this.uploadPart(buffer.subarray(0, this.partSize))
      buffer = buffer.subarray(this.partSize)
    }
    this.pending = buffer.length ? [buffer.slice()] : []
    this.pendingLength = buffer.length
  }

  private async uploadPart(bytes: Uint8Array) {
    const partNumber = this.state.parts.length + 1
    const part = await this.store.uploadPart(this.row.pathname, this.state.uploadId, partNumber, bytes)
    this.state.parts.push({ partNumber, etag: part.etag })
  }

  private async addEntry(name: string, data: Uint8Array, date: Date, compress: boolean) {
    const { bytes, record } = await entryBytes(name, data, { offset: this.state.offset, date, compress })
    await this.write(bytes)
    this.journal.records.push(record)
  }

  private startDate() {
    return new Date(this.state.startedAt)
  }

  /** Writes the next NDJSON file of the current table (up to PART_ROWS rows), or moves on. */
  private async nextTablePart() {
    const name = EXPORTED_TABLES[this.state.table]
    if (!name) {
      this.state.phase = 'files'
      return
    }
    const table = tableByName.get(name)
    if (!table) throw new Error(`Unknown table ${name}`)
    const columns = getTableColumns(table)
    const lines: string[] = []
    let bytes = 0
    let read = 0
    let more = true
    while (read < PART_ROWS && bytes < PART_BYTES) {
      const limit = Math.min(PAGE_ROWS, PART_ROWS - read)
      const page = (await this.db
        .select({ ...columns, __rowid: sql<number>`rowid` })
        .from(table)
        .where(sql`rowid > ${this.state.cursor}`)
        .orderBy(sql`rowid`)
        .limit(limit)) as Record<string, unknown>[]
      for (const record of page) {
        const sqlRow: Record<string, unknown> = {}
        for (const [key, column] of Object.entries(columns)) sqlRow[column.name] = record[key]
        this.state.cursor = Number(record.__rowid)
        const exported = exportRow(name, sqlRow)
        if (!exported) continue
        const line = JSON.stringify(exported)
        lines.push(line)
        bytes += line.length + 1
      }
      read += page.length
      if (page.length < limit) {
        more = false
        break
      }
    }
    if (lines.length || this.state.part === 1) {
      const path = this.state.part === 1 ? `tables/${name}.ndjson` : `tables/${name}.${this.state.part}.ndjson`
      await this.addEntry(path, encoder.encode(lines.length ? `${lines.join('\n')}\n` : ''), this.startDate(), true)
      this.state.rows[name] = (this.state.rows[name] ?? 0) + lines.length
      ;(this.state.tableFiles[name] ??= []).push(path)
    }
    if (more) {
      this.state.part++
    } else {
      this.state.table++
      this.state.cursor = 0
      this.state.part = 1
      if (this.state.table >= EXPORTED_TABLES.length) this.state.phase = 'files'
    }
  }

  private unprefixed(pathname: string) {
    const ws = this.options.workspaceId
    return ws && pathname.startsWith(`${ws}/`) ? pathname.slice(ws.length + 1) : pathname
  }

  /** Copies the next stored file into `files/`, or moves on to the next kind of file. */
  private async nextFile() {
    const source = FILE_SOURCES[this.state.fileSource]
    if (!source) {
      this.state.phase = 'finish'
      return
    }
    const next = await this.nextFileOf(source)
    if (!next) {
      this.state.fileSource++
      this.state.fileCursor = 0
      return
    }
    this.state.fileCursor = next.cursor
    const storedPath = this.unprefixed(next.pathname)
    const data = await this.store.get(next.pathname)
    const entry: FileIndexEntry = { ...next.entry, storedPath, path: null }
    if (!data) {
      entry.missing = true
      this.state.missingFiles++
    } else {
      entry.path = `files/${storedPath}`
      entry.size = data.length
      await this.addEntry(entry.path, data, next.date, false)
      this.state.files++
      this.state.fileBytes += data.length
    }
    this.journal.files.push(entry)
  }

  private async nextFileOf(source: FileSource): Promise<{
    cursor: number
    pathname: string
    date: Date
    entry: Omit<FileIndexEntry, 'storedPath' | 'path'>
  } | null> {
    if (source === 'attachments') {
      const a = tables.attachments
      const [row] = await this.db
        .select()
        .from(a)
        .where(sql`${a.id} > ${this.state.fileCursor}`)
        .orderBy(a.id)
        .limit(1)
      if (!row) return null
      const owners = {
        ticketId: row.ticketId,
        commentId: row.commentId,
        messageId: row.messageId,
        taskId: row.taskId,
        taskCommentId: row.taskCommentId,
        conversationMessageId: row.conversationMessageId,
      }
      return {
        cursor: row.id,
        pathname: row.pathname,
        date: row.createdAt,
        entry: {
          kind: 'attachment',
          name: row.name,
          contentType: row.contentType,
          size: row.size,
          attachmentId: row.id,
          ...(row.uploaderId ? { userId: row.uploaderId } : {}),
          ...Object.fromEntries(Object.entries(owners).filter(([, v]) => v !== null)),
        },
      }
    }
    if (source === 'avatars') {
      const u = tables.users
      const [row] = await this.db
        .select({ rowid: sql<number>`rowid`, id: u.id, avatarKey: u.avatarKey })
        .from(u)
        .where(and(isNotNull(u.avatarKey), sql`rowid > ${this.state.fileCursor}`))
        .orderBy(sql`rowid`)
        .limit(1)
      if (!row?.avatarKey) return null
      return {
        cursor: Number(row.rowid),
        pathname: row.avatarKey,
        date: this.startDate(),
        entry: { kind: 'avatar', name: row.avatarKey.split('/').pop()!, contentType: null, size: 0, userId: row.id },
      }
    }
    // The logo: one file, named in the `branding` setting.
    if (this.state.fileCursor > 0) return null
    const [row] = await this.db.select().from(tables.settings).where(eq(tables.settings.key, 'branding')).limit(1)
    const logo = (row?.value as { logo?: unknown } | undefined)?.logo
    if (typeof logo !== 'string' || !logo) return null
    return {
      cursor: 1,
      pathname: logo,
      date: this.startDate(),
      entry: { kind: 'logo', name: logo.split('/').pop()!, contentType: null, size: 0 },
    }
  }

  private progress(phase: ExportProgress['phase']): ExportProgress {
    return {
      phase,
      tablesDone: Math.min(this.state.table, EXPORTED_TABLES.length),
      tablesTotal: EXPORTED_TABLES.length,
      rows: Object.values(this.state.rows).reduce((n, r) => n + r, 0),
      files: this.state.files,
      bytes: this.state.offset,
    }
  }

  private async schemaMigration() {
    try {
      const rows = await this.db.all<{ name: string }>(
        sql.raw('SELECT name FROM _hub_migrations ORDER BY name DESC LIMIT 1'),
      )
      return rows[0]?.name.replace(/\.sql$/, '') ?? null
    } catch {
      return null
    }
  }

  private manifest(finishedAt: Date, schemaMigration: string | null) {
    return {
      format: EXPORT_FORMAT,
      formatVersion: EXPORT_FORMAT_VERSION,
      app: { name: 'Tenzi', version: this.options.appVersion },
      exportId: this.row.id,
      workspaceId: this.options.workspaceId,
      createdAt: this.startDate().toISOString(),
      finishedAt: finishedAt.toISOString(),
      schemaMigration,
      tables: EXPORTED_TABLES.map((name) => ({
        name,
        rows: this.state.rows[name] ?? 0,
        files: this.state.tableFiles[name] ?? [],
        columns: exportedColumns(name),
      })),
      excludedTables: Object.entries(EXPORT_POLICY)
        .filter(([, p]) => !p.export)
        .map(([name, p]) => ({ name, reason: p.export ? '' : p.reason })),
      files: {
        index: 'files/index.json',
        count: this.state.files,
        bytes: this.state.fileBytes,
        missing: this.state.missingFiles,
      },
      notes: [
        'Each table is newline-delimited JSON, one row per line, keyed by its SQL column names. Large tables continue in numbered files (tables/<name>.2.ndjson, …).',
        'Timestamps are ISO 8601 (UTC); booleans are true/false; JSON columns are JSON.',
        'Secrets are left out: columns listed as omitted are absent, and values encrypted with the app secret, or settings fields that hold secrets, read "[redacted]".',
        'The export reads the workspace while it is in use: changes made while it ran may or may not be included.',
      ],
    }
  }

  private async finish(): Promise<StepResult> {
    const finishedAt = new Date(this.options.now?.() ?? Date.now())
    await this.addEntry(
      'files/index.json',
      encoder.encode(JSON.stringify(this.journal.files, null, 2)),
      finishedAt,
      true,
    )
    await this.addEntry(
      'manifest.json',
      encoder.encode(JSON.stringify(this.manifest(finishedAt, await this.schemaMigration()), null, 2)),
      finishedAt,
      true,
    )
    const directory = centralDirectory(this.journal.records, this.state.offset)
    await this.write(directory)
    const rest = concatBytes(this.pending)
    if (rest.length || !this.state.parts.length) await this.uploadPart(rest)
    await this.store.completeMultipartUpload(this.row.pathname, this.state.uploadId, this.state.parts)
    const progress = this.progress('done')
    const t = tables.workspaceExports
    await this.db
      .update(t)
      .set({
        status: 'done',
        size: this.state.offset,
        progress,
        state: null,
        error: null,
        attempts: 0,
        leaseId: null,
        leaseUntil: null,
        finishedAt,
        expiresAt: new Date(finishedAt.getTime() + EXPORT_TTL_MS),
      })
      .where(and(eq(t.id, this.row.id), eq(t.leaseId, this.leaseId)))
    await this.store.del([this.state.journalKey, this.state.pendingKey].filter((k): k is string => !!k)).catch(() => {})
    return { ran: true, status: 'done', progress }
  }

  /** Saves where this step got to, under names of its own, then drops the previous step's. */
  private async save(): Promise<StepResult> {
    const previous = [this.state.journalKey, this.state.pendingKey].filter((k): k is string => !!k)
    const step = this.state.step + 1
    const base = `${this.row.pathname.replace(/\.zip$/, '')}.work/${step}-${this.leaseId.slice(0, 8)}`
    const journalKey = `${base}-journal.json`
    await this.store.put(journalKey, encoder.encode(JSON.stringify(this.journal)), 'application/json')
    let pendingKey: string | null = null
    const rest = concatBytes(this.pending)
    if (rest.length) {
      pendingKey = `${base}-pending.bin`
      await this.store.put(pendingKey, rest, 'application/octet-stream')
    }
    const state: ExportState = { ...this.state, step, journalKey, pendingKey }
    const progress = this.progress(state.phase === 'finish' ? 'finishing' : state.phase)
    const t = tables.workspaceExports
    const saved = await this.db
      .update(t)
      .set({
        state: state as unknown as Record<string, unknown>,
        progress,
        attempts: 0,
        error: null,
        leaseId: null,
        leaseUntil: null,
      })
      .where(and(eq(t.id, this.row.id), eq(t.leaseId, this.leaseId)))
      .returning({ id: t.id })
    if (!saved.length) {
      // The lease ran out and another runner took over: keep its files, drop ours.
      await this.store.del([journalKey, pendingKey].filter((k): k is string => !!k)).catch(() => {})
      throw new Error('This step took longer than its lease')
    }
    await this.store.del(previous).catch(() => {})
    return { ran: true, status: 'running', progress }
  }
}

/** The export to work on next: the oldest one queued or running whose lease is free. */
export async function nextExportId(database: UsageDatabase, now = Date.now()) {
  const t = tables.workspaceExports
  const [row] = await database
    .select({ id: t.id })
    .from(t)
    .where(and(inArray(t.status, ['queued', 'running']), or(isNull(t.leaseUntil), lt(t.leaseUntil, now))))
    .orderBy(t.createdAt)
    .limit(1)
  return row?.id ?? null
}

/**
 * Hourly housekeeping: deletes archives past their expiry (the row stays, as `expired`, for the list), gives up exports
 * stuck for days, and forgets old rows.
 */
export async function pruneExports(database: UsageDatabase, store: ExportStore, now = Date.now()) {
  const t = tables.workspaceExports
  const expired = await database
    .select()
    .from(t)
    .where(and(eq(t.status, 'done'), lt(t.expiresAt, new Date(now))))
  for (const row of expired) {
    await store.del([row.pathname])
    await database.update(t).set({ status: 'expired' }).where(eq(t.id, row.id))
  }
  const stuck = await database
    .select()
    .from(t)
    .where(
      and(
        inArray(t.status, ['queued', 'running']),
        lt(t.createdAt, new Date(now - EXPORT_GIVE_UP_MS)),
        or(isNull(t.leaseUntil), lt(t.leaseUntil, now)),
      ),
    )
  for (const row of stuck) await failExport(database, store, row, 'The export did not finish in time')
  await database
    .delete(t)
    .where(and(inArray(t.status, ['failed', 'expired']), lt(t.createdAt, new Date(now - EXPORT_KEEP_ROWS_MS))))
  return { expired: expired.length, stuck: stuck.length }
}
