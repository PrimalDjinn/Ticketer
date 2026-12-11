// Whole-workspace exports (apps/docs/admin/export-data.md): the ZIP writer, what is left out, paging, resuming across
// steps, housekeeping, and the control token's audience. Runs on an in-memory SQLite database brought up with the real
// migrations, with an in-memory blob store that enforces R2's multipart rules.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'vitest'
import { createClient } from '@libsql/client'
import { eq, getTableColumns, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/libsql'
import * as tables from '../server/db/schema.ts'
import { EXPORT_POLICY, EXPORTED_TABLES, exportRow, REDACTED } from '../server/utils/export/policy.ts'
import { centralDirectory, crc32, entryBytes, type ZipRecord } from '../server/utils/export/zip.ts'
import {
  EXPORT_MAX_ATTEMPTS,
  EXPORT_TTL_MS,
  exportPathname,
  nextExportId,
  pruneExports,
  queueExport,
  runExportStep,
  schemaTables,
  type ExportStore,
} from '../server/utils/export/archive.ts'
import { CONTROL_AUDIENCES, CONTROL_TYP, base64UrlEncode, verifyControlToken } from '../shared/utils/entitlements.ts'

async function database() {
  const db = drizzle(createClient({ url: ':memory:' }))
  const dir = fileURLToPath(new URL('../server/db/migrations/sqlite/', import.meta.url))
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    for (const statement of readFileSync(dir + file, 'utf8')
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean))
      await db.run(sql.raw(statement))
  }
  await db.run(sql.raw('CREATE TABLE _hub_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE)'))
  await db.run(sql.raw("INSERT INTO _hub_migrations (name) VALUES ('0029_push_devices'), ('0030_workspace_exports')"))
  return db
}

// ---------------------------------------------------------------------------------------------------------------------
// A tiny ZIP reader, to check archives independently of the writer
// ---------------------------------------------------------------------------------------------------------------------

async function inflateRaw(data: Uint8Array) {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function readZip(zip: Uint8Array) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  let end = zip.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  assert.ok(end >= 0, 'end of central directory')
  let count = view.getUint16(end + 10, true)
  let cdOffset = view.getUint32(end + 16, true)
  let zip64 = false
  if (count === 0xffff || cdOffset === 0xffffffff) {
    zip64 = true
    const locator = end - 20
    assert.equal(view.getUint32(locator, true), 0x07064b50, 'zip64 locator')
    const record = Number(view.getBigUint64(locator + 8, true))
    assert.equal(view.getUint32(record, true), 0x06064b50, 'zip64 end record')
    count = Number(view.getBigUint64(record + 32, true))
    cdOffset = Number(view.getBigUint64(record + 48, true))
  }
  const entries = new Map<string, Uint8Array>()
  let at = cdOffset
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(at, true), 0x02014b50, 'central header')
    const method = view.getUint16(at + 10, true)
    const crc = view.getUint32(at + 16, true)
    const compressed = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    let offset = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength))
    if (offset === 0xffffffff) {
      const extra = at + 46 + nameLength
      assert.equal(view.getUint16(extra, true), 1, 'zip64 extra')
      offset = Number(view.getBigUint64(extra + 4, true))
    }
    assert.equal(view.getUint32(offset, true), 0x04034b50, `local header of ${name}`)
    const localName = view.getUint16(offset + 26, true)
    const localExtra = view.getUint16(offset + 28, true)
    const raw = zip.subarray(offset + 30 + localName + localExtra, offset + 30 + localName + localExtra + compressed)
    const data = method === 8 ? await inflateRaw(raw) : raw.slice()
    assert.equal(data.length, size, `size of ${name}`)
    assert.equal(crc32(data), crc, `CRC of ${name}`)
    assert.ok(!entries.has(name), `${name} appears once`)
    entries.set(name, data)
    at += 46 + nameLength + extraLength + commentLength
  }
  return { entries, zip64 }
}

/** `unzip -t` on the archive, when the system has it. */
function systemUnzipTest(zip: Uint8Array) {
  try {
    execFileSync('unzip', ['-v'], { stdio: 'ignore' })
  } catch {
    return null
  }
  const dir = mkdtempSync(join(tmpdir(), 'export-test-'))
  try {
    const file = join(dir, 'archive.zip')
    writeFileSync(file, zip)
    return execFileSync('unzip', ['-t', file], { encoding: 'utf8' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Random bytes (getRandomValues fills at most 64 KiB at a time). */
function randomBytes(length: number) {
  const out = new Uint8Array(length)
  for (let at = 0; at < length; at += 65_536) crypto.getRandomValues(out.subarray(at, Math.min(length, at + 65_536)))
  return out
}

// ---------------------------------------------------------------------------------------------------------------------
// ZIP writer
// ---------------------------------------------------------------------------------------------------------------------

async function buildZip(files: [string, Uint8Array, boolean][], options: { forceZip64?: boolean } = {}) {
  const parts: Uint8Array[] = []
  const records: ZipRecord[] = []
  let offset = 0
  for (const [name, data, compress] of files) {
    const { bytes, record } = await entryBytes(name, data, { offset, date: new Date('2026-12-10T12:34:56Z'), compress })
    parts.push(bytes)
    records.push(record)
    offset += bytes.length
  }
  parts.push(centralDirectory(records, offset, options))
  const zip = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    zip.set(p, at)
    at += p.length
  }
  return { zip, records }
}

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
  assert.equal(crc32(new Uint8Array()), 0)
})

test('the ZIP writer makes archives that read back, stored and deflated, with and without ZIP64', async () => {
  const text = new TextEncoder().encode(`${'{"id":1,"body":"hello"}\n'.repeat(400)}`)
  const binary = randomBytes(70_000)
  const files: [string, Uint8Array, boolean][] = [
    ['tables/tickets.ndjson', text, true],
    ['files/tickets/01ABC-photo.png', binary, true],
    ['files/tickets/Ünïcödé name.txt', new TextEncoder().encode('ok'), false],
    ['tables/empty.ndjson', new Uint8Array(), true],
    ['/../escape/../manifest.json', new TextEncoder().encode('{}'), true],
  ]
  for (const forceZip64 of [false, true]) {
    const { zip, records } = await buildZip(files, { forceZip64 })
    assert.equal(records[0]!.method, 8, 'text is deflated')
    assert.ok(records[0]!.compressedSize < text.length / 10)
    assert.equal(records[1]!.method, 0, 'random bytes are stored: deflating does not help')
    assert.equal(records[4]!.name, 'escape/manifest.json', 'no absolute or parent paths')
    const { entries, zip64 } = await readZip(zip)
    assert.equal(zip64, forceZip64)
    assert.deepEqual(
      [...entries.keys()],
      [
        'tables/tickets.ndjson',
        'files/tickets/01ABC-photo.png',
        'files/tickets/Ünïcödé name.txt',
        'tables/empty.ndjson',
        'escape/manifest.json',
      ],
    )
    assert.deepEqual(entries.get('tables/tickets.ndjson'), text)
    assert.deepEqual(entries.get('files/tickets/01ABC-photo.png'), binary)
    const unzip = systemUnzipTest(zip)
    if (unzip !== null) assert.match(unzip, /No errors detected/, unzip)
  }
})

// ---------------------------------------------------------------------------------------------------------------------
// What is left out
// ---------------------------------------------------------------------------------------------------------------------

/** Column names that look like secrets: none of them may reach an archive. */
const SECRET_COLUMN = /(hash|secret|password|(^|_)token$|p256dh|^auth$|public_key|challenge|nonce|^code|refresh)/

test('every table in the schema has an export decision, and only real tables and columns are named', () => {
  const schema = schemaTables()
  assert.deepEqual([...schema.keys()].sort(), Object.keys(EXPORT_POLICY).sort(), 'add new tables to EXPORT_POLICY')
  for (const [name, policy] of Object.entries(EXPORT_POLICY)) {
    if (!policy.export) {
      assert.ok(policy.reason.length > 5, `${name} needs a reason`)
      continue
    }
    const columns = Object.values(getTableColumns(schema.get(name)!)).map((c) => c.name)
    for (const column of [...(policy.omit ?? []), ...(policy.redact ?? [])])
      assert.ok(columns.includes(column), `${name}.${column} exists`)
  }
})

test('no column that looks like a secret is exported', () => {
  const leaks: string[] = []
  for (const [name, table] of schemaTables()) {
    const policy = EXPORT_POLICY[name]!
    if (!policy.export) continue
    for (const column of Object.values(getTableColumns(table))) {
      if (!SECRET_COLUMN.test(column.name)) continue
      if (policy.omit?.includes(column.name) || policy.redact?.includes(column.name)) continue
      leaks.push(`${name}.${column.name}`)
    }
  }
  assert.deepEqual(leaks, [])
  // The ones named in the export docs, explicitly.
  const out = (table: string, column?: string) => {
    const policy = EXPORT_POLICY[table]!
    return !policy.export || (column !== undefined && !!policy.omit?.includes(column))
  }
  for (const [table, column] of [
    ['users', 'password_hash'],
    ['invites', 'token_hash'],
    ['integration_apps', 'key_hash'],
    ['integration_apps', 'signing_secret'],
    ['apps', 'signing_secret'],
    ['webhooks', 'secret'],
  ] as const)
    assert.ok(out(table, column), `${table}.${column}`)
  for (const table of [
    'sessions',
    'totp_authenticators',
    'recovery_codes',
    'passkeys',
    'webauthn_challenges',
    'api_tokens',
    'oauth_codes',
    'oauth_clients',
    'push_subscriptions',
    'push_devices',
    'rate_limits',
    'idempotency_keys',
    'integration_nonces',
    'login_links',
    'password_resets',
    'email_changes',
  ])
    assert.ok(out(table), table)
  assert.deepEqual(EXPORT_POLICY.monitors, { export: true, redact: ['headers'] })
  assert.deepEqual(EXPORT_POLICY.alert_channels, { export: true, redact: ['config'] })
})

test('rows are scrubbed: omitted columns, redacted columns, encrypted values and secret settings', () => {
  assert.deepEqual(
    exportRow('users', { id: 'u1', email: 'jane@example.com', password_hash: 'scrypt$abc', created_at: new Date(0) }),
    {
      id: 'u1',
      email: 'jane@example.com',
      created_at: '1970-01-01T00:00:00.000Z',
    },
  )
  assert.equal(exportRow('sessions', { id: 's1' }), null)
  assert.deepEqual(exportRow('monitors', { id: 1, headers: 'enc:v1:aaa.bbb' }), { id: 1, headers: REDACTED })
  assert.deepEqual(exportRow('monitors', { id: 1, headers: null }), { id: 1, headers: null })
  assert.deepEqual(
    exportRow('settings', { key: 'mail', value: { host: 'smtp.example.com', user: 'jane', password: 'enc:v1:x.y' } }),
    {
      key: 'mail',
      value: { host: 'smtp.example.com', user: 'jane', password: REDACTED },
    },
  )
  assert.deepEqual(
    exportRow('settings', {
      key: 'ai',
      value: { provider: 'openai', apiKey: 'sk-plain', openrouterApiKey: null, cloudflareApiToken: '' },
    }),
    {
      key: 'ai',
      value: { provider: 'openai', apiKey: REDACTED, openrouterApiKey: null, cloudflareApiToken: '' },
    },
  )
  assert.equal(exportRow('settings', { key: 'vapid', value: { publicKey: 'p', privateKey: 'enc:v1:x' } }), null)
  assert.equal(exportRow('settings', { key: 'managed.control.jti.abc', value: { usedAt: 1 } }), null)
  assert.deepEqual(exportRow('events', { id: 'evt_1', data: { nested: ['enc:v1:x.y', 'plain'] } }), {
    id: 'evt_1',
    data: { nested: [REDACTED, 'plain'] },
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// The export job
// ---------------------------------------------------------------------------------------------------------------------

const PART = 64 * 1024

/** Blob storage in memory, with R2's multipart rules: every part but the last the same size, at least `minPart`. */
function memoryStore(options: { minPart?: number; failUploads?: number } = {}) {
  const blobs = new Map<string, Uint8Array>()
  const uploads = new Map<string, { key: string; parts: Map<number, Uint8Array> }>()
  let failUploads = options.failUploads ?? 0
  const store: ExportStore = {
    async get(key) {
      return blobs.get(key)?.slice() ?? null
    },
    async put(key, body) {
      blobs.set(key, body.slice())
    },
    async del(keys) {
      for (const key of keys) blobs.delete(key)
    },
    async createMultipartUpload(key) {
      const id = crypto.randomUUID()
      uploads.set(id, { key, parts: new Map() })
      return id
    },
    async uploadPart(key, uploadId, partNumber, body) {
      if (failUploads > 0) {
        failUploads--
        throw new Error('storage unavailable')
      }
      const upload = uploads.get(uploadId)
      assert.ok(upload && upload.key === key, 'known upload')
      upload.parts.set(partNumber, body.slice())
      return { partNumber, etag: `"${partNumber}-${body.length}"` }
    },
    async completeMultipartUpload(key, uploadId, parts) {
      const upload = uploads.get(uploadId)
      assert.ok(upload && upload.key === key, 'known upload')
      const sizes = parts.map((p) => upload.parts.get(p.partNumber)!.length)
      assert.deepEqual(
        parts.map((p) => p.partNumber),
        sizes.map((_, i) => i + 1),
      )
      for (const size of sizes.slice(0, -1)) {
        assert.equal(size, sizes[0], 'parts but the last have the same size')
        assert.ok(size >= (options.minPart ?? 0))
      }
      const out = new Uint8Array(sizes.reduce((n, s) => n + s, 0))
      let at = 0
      for (const p of parts) {
        out.set(upload.parts.get(p.partNumber)!, at)
        at += upload.parts.get(p.partNumber)!.length
      }
      blobs.set(key, out)
      uploads.delete(uploadId)
    },
    async abortMultipartUpload(_key, uploadId) {
      uploads.delete(uploadId)
    },
  }
  return { store, blobs, uploads, setFailUploads: (n: number) => (failUploads = n) }
}

const ADMIN_HASH = 'scrypt$16384$8$1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNo'

async function seed(db: Awaited<ReturnType<typeof database>>, blobs: Map<string, Uint8Array>) {
  await db.insert(tables.users).values([
    {
      id: 'admin1',
      email: 'admin@example.com',
      name: 'admin',
      role: 'admin',
      isGuest: false,
      passwordHash: ADMIN_HASH,
      avatarKey: 'ws_1/avatars/a1.png',
    },
    {
      id: 'jane1',
      email: 'jane@example.com',
      name: 'jane',
      role: 'external',
      isGuest: false,
      passwordHash: ADMIN_HASH,
    },
  ])
  await db.insert(tables.sessions).values({ id: 'sess_secret', userId: 'admin1', lastSeenAt: new Date() })
  await db.insert(tables.totpAuthenticators).values({ userId: 'admin1', secret: 'enc:v1:totp.secret' })
  await db.insert(tables.recoveryCodes).values({ userId: 'admin1', codeHash: 'recoveryhash' })
  await db
    .insert(tables.apiTokens)
    .values({ id: 'tok1', userId: 'admin1', name: 'CI', keyHash: 'tokenhash', keyPrefix: 'tkp_abc', scopes: [] })
  await db.insert(tables.invites).values({ email: 'new@example.com', tokenHash: 'invitehash', expiresAt: new Date() })
  await db
    .insert(tables.webhooks)
    .values({ id: 'wh_1', name: 'Hook', url: 'https://hooks.example.com', events: ['*'], secret: 'enc:v1:whsec.x' })
  await db.insert(tables.settings).values([
    { key: 'mail', value: { host: 'smtp.example.com', password: 'enc:v1:mail.pw' } },
    { key: 'vapid', value: { publicKey: 'BPub', privateKey: 'enc:v1:vapid.private' } },
    { key: 'managed.control.jti.abc', value: { usedAt: 1 } },
    { key: 'branding', value: { name: 'Acme', logo: 'ws_1/branding/logo.png' } },
  ])
  await db.insert(tables.tickets).values(
    Array.from({ length: 30 }, (_, i) => ({
      reference: `T-${i + 1}`,
      title: `Ticket ${i + 1}`,
      info: `Something broke ${i + 1}`,
      creatorId: 'jane1',
    })),
  )
  await db.insert(tables.comments).values({ ticketId: 1, authorId: 'admin1', body: 'Internal note', internal: true })
  // Enough rows for several pages and two NDJSON files.
  const project = await db.insert(tables.projects).values({ key: 'SUP', name: 'Support' }).returning()
  const status = await db.insert(tables.projectStatuses).values({ projectId: project[0]!.id, name: 'Todo' }).returning()
  await db.insert(tables.tasks).values({ projectId: project[0]!.id, number: 1, title: 'Task', statusId: status[0]!.id })
  const activity = Array.from({ length: 5_300 }, (_, i) => ({
    taskId: 1,
    field: 'title',
    fromValue: `v${i}`,
    toValue: `v${i + 1}`,
  }))
  for (let i = 0; i < activity.length; i += 500) await db.insert(tables.taskActivity).values(activity.slice(i, i + 500))
  const files: [string, string, Uint8Array][] = [
    ['ws_1/tickets/01A-report.pdf', 'report.pdf', randomBytes(150_000)],
    ['ws_1/tickets/01B-notes.txt', 'notes (final).txt', new TextEncoder().encode('Notes')],
    ['ws_1/tickets/01C-gone.png', 'gone.png', new Uint8Array()],
  ]
  for (const [pathname, name, data] of files) {
    await db.insert(tables.attachments).values({
      pathname,
      name,
      contentType: 'application/octet-stream',
      size: data.length,
      ticketId: 1,
      uploaderId: 'jane1',
    })
    if (!pathname.includes('gone')) blobs.set(pathname, data)
  }
  blobs.set('ws_1/avatars/a1.png', new Uint8Array([1, 2, 3]))
  blobs.set('ws_1/branding/logo.png', new Uint8Array([4, 5, 6]))
}

async function runToEnd(
  db: Awaited<ReturnType<typeof database>>,
  store: ExportStore,
  exportId: string,
  entriesPerStep: number,
) {
  let steps = 0
  for (; steps < 1_000; steps++) {
    let entries = 0
    const result = await runExportStep({
      database: db,
      store,
      exportId,
      shouldYield: () => entries++ >= entriesPerStep,
      leaseMs: 60_000,
      appVersion: '2.0.0',
      workspaceId: 'ws_1',
      partSize: PART,
    })
    if (!result.ran || result.status !== 'running') return { result, steps: steps + 1 }
  }
  throw new Error('the export never finished')
}

const ndjson = (data: Uint8Array) =>
  new TextDecoder()
    .decode(data)
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>)

test('an export in one go and one resumed after every entry make the same archive, with nothing secret in it', async () => {
  const archives: Map<string, Uint8Array>[] = []
  // The same data both times: one database, one export after the other.
  const db = await database()
  const { store, blobs } = memoryStore({ minPart: PART })
  await seed(db, blobs)
  for (const entriesPerStep of [Number.POSITIVE_INFINITY, 1]) {
    const { row } = await queueExport(db, { via: 'admin', requestedById: 'admin1', pathnameFor: (p) => `ws_1/${p}` })
    assert.match(row.pathname, /^ws_1\/exports\/\d{8}T\d{6}Z-exp_[0-9a-z]{26}\.zip$/)
    const { result, steps } = await runToEnd(db, store, row.id, entriesPerStep)
    assert.equal(result.ran && result.status, 'done')
    if (entriesPerStep === 1) assert.ok(steps > 50, `resumed many times (${steps} steps)`)
    else assert.equal(steps, 1)
    const [done] = await db.select().from(tables.workspaceExports).where(eq(tables.workspaceExports.id, row.id))
    assert.equal(done!.status, 'done')
    assert.equal(done!.state, null)
    assert.ok(done!.expiresAt!.getTime() - done!.finishedAt!.getTime() === EXPORT_TTL_MS)
    const zip = blobs.get(row.pathname)!
    assert.equal(done!.size, zip.length)
    // The step files were cleaned up.
    assert.deepEqual(
      [...blobs.keys()].filter((k) => k.includes('.work/')),
      [],
    )
    const unzip = systemUnzipTest(zip)
    if (unzip !== null) assert.match(unzip, /No errors detected/, unzip)
    const { entries } = await readZip(zip)
    archives.push(entries)

    const manifest = JSON.parse(new TextDecoder().decode(entries.get('manifest.json')!))
    assert.equal(manifest.format, 'ticketer-workspace-export')
    assert.equal(manifest.formatVersion, 1)
    assert.equal(manifest.schemaMigration, '0030_workspace_exports')
    assert.equal(manifest.workspaceId, 'ws_1')
    assert.deepEqual(
      manifest.tables.map((t: { name: string }) => t.name),
      EXPORTED_TABLES,
    )
    const counts = Object.fromEntries(manifest.tables.map((t: { name: string; rows: number }) => [t.name, t.rows]))
    assert.equal(counts.users, 2)
    assert.equal(counts.tickets, 30)
    assert.equal(counts.task_activity, 5_300)
    assert.equal(counts.settings, 2, 'mail and branding; not vapid or control-token ids')
    assert.ok(manifest.excludedTables.some((t: { name: string }) => t.name === 'sessions'))
    // Every table has its file; a big one continues in a numbered file.
    for (const table of manifest.tables) for (const file of table.files) assert.ok(entries.has(file), file)
    assert.deepEqual(manifest.tables.find((t: { name: string }) => t.name === 'task_activity').files, [
      'tables/task_activity.ndjson',
      'tables/task_activity.2.ndjson',
    ])
    const activity = [
      ...ndjson(entries.get('tables/task_activity.ndjson')!),
      ...ndjson(entries.get('tables/task_activity.2.ndjson')!),
    ]
    assert.equal(activity.length, 5_300)
    assert.equal(new Set(activity.map((r) => r.id)).size, 5_300, 'no row twice across pages and steps')
    for (const name of ['sessions', 'totp_authenticators', 'recovery_codes', 'api_tokens'])
      assert.ok(!entries.has(`tables/${name}.ndjson`), name)

    const users = ndjson(entries.get('tables/users.ndjson')!)
    assert.deepEqual(Object.keys(users[0]!).includes('password_hash'), false)
    assert.equal(users[0]!.email, 'admin@example.com')
    assert.equal(typeof users[0]!.created_at, 'string')
    const settings = ndjson(entries.get('tables/settings.ndjson')!)
    assert.deepEqual(settings.find((s) => s.key === 'mail')!.value, { host: 'smtp.example.com', password: REDACTED })
    // Nothing secret anywhere in the archive.
    const everything = new TextDecoder().decode(zip)
    for (const secret of [
      'scrypt$',
      ADMIN_HASH,
      'enc:v1:',
      'sess_secret',
      'recoveryhash',
      'tokenhash',
      'invitehash',
      'whsec',
      'vapid.private',
    ])
      for (const [name, data] of entries)
        assert.ok(!new TextDecoder().decode(data).includes(secret), `${secret} in ${name}`)
    assert.ok(!everything.includes('enc:v1:'))

    const index = JSON.parse(new TextDecoder().decode(entries.get('files/index.json')!))
    assert.deepEqual(
      index.map((f: { path: string | null; kind: string; name: string }) => [f.kind, f.path, f.name]),
      [
        ['attachment', 'files/tickets/01A-report.pdf', 'report.pdf'],
        ['attachment', 'files/tickets/01B-notes.txt', 'notes (final).txt'],
        ['attachment', null, 'gone.png'],
        ['avatar', 'files/avatars/a1.png', 'a1.png'],
        ['logo', 'files/branding/logo.png', 'logo.png'],
      ],
    )
    assert.equal(index[2].missing, true)
    assert.equal(index[0].ticketId, 1)
    assert.deepEqual(entries.get('files/tickets/01A-report.pdf'), blobs.get('ws_1/tickets/01A-report.pdf'))
    assert.deepEqual(manifest.files, { index: 'files/index.json', count: 4, bytes: 150_000 + 5 + 6, missing: 1 })
  }
  // Same entries, same content, apart from the manifest's times and ids.
  const [once, resumed] = archives as [Map<string, Uint8Array>, Map<string, Uint8Array>]
  assert.deepEqual([...once.keys()], [...resumed.keys()])
  for (const [name, data] of once) if (name !== 'manifest.json') assert.deepEqual(resumed.get(name), data, name)
})

test('only one export runs at a time, and one runner works on it at a time', async () => {
  const db = await database()
  const { store } = memoryStore()
  const first = await queueExport(db, { via: 'admin', requestedById: null, pathnameFor: (p) => p })
  const again = await queueExport(db, { via: 'control', requestedById: null, pathnameFor: (p) => p })
  assert.equal(first.created, true)
  assert.equal(again.created, false)
  assert.equal(again.row.id, first.row.id)
  assert.equal(await nextExportId(db), first.row.id)
  // A runner holds the lease: another is turned away until it ends.
  await db
    .update(tables.workspaceExports)
    .set({ leaseId: 'other', leaseUntil: Date.now() + 60_000 })
    .where(eq(tables.workspaceExports.id, first.row.id))
  const busy = await runExportStep({
    database: db,
    store,
    exportId: first.row.id,
    shouldYield: () => false,
    leaseMs: 1000,
    appVersion: 'x',
    workspaceId: null,
  })
  assert.deepEqual(busy, { ran: false, reason: 'busy' })
  assert.equal(await nextExportId(db), null)
  // A lease that ran out (the runner died) no longer blocks.
  await db
    .update(tables.workspaceExports)
    .set({ leaseUntil: Date.now() - 1 })
    .where(eq(tables.workspaceExports.id, first.row.id))
  const { result } = await runToEnd(db, store, first.row.id, 3)
  assert.equal(result.ran && result.status, 'done')
  assert.deepEqual(
    await runExportStep({
      database: db,
      store,
      exportId: first.row.id,
      shouldYield: () => false,
      leaseMs: 1000,
      appVersion: 'x',
      workspaceId: null,
    }),
    { ran: false, reason: 'finished' },
  )
  assert.equal(
    (await queueExport(db, { via: 'admin', requestedById: null, pathnameFor: (p) => p })).created,
    true,
    'a new one once the last finished',
  )
})

test('a failed step is retried from the last saved point; repeated failures give up and clean up', async () => {
  const db = await database()
  const memory = memoryStore({ minPart: PART })
  await seed(db, memory.blobs)
  const { row } = await queueExport(db, { via: 'admin', requestedById: null, pathnameFor: (p) => p })
  // A few steps succeed, then storage fails once mid-step: the next step carries on from the saved state.
  for (let i = 0; i < 20; i++) {
    let n = 0
    await runExportStep({
      database: db,
      store: memory.store,
      exportId: row.id,
      shouldYield: () => n++ >= 1,
      leaseMs: 60_000,
      appVersion: 'x',
      workspaceId: 'ws_1',
      partSize: PART,
    })
  }
  memory.setFailUploads(1)
  const failed = await runExportStep({
    database: db,
    store: memory.store,
    exportId: row.id,
    shouldYield: () => false,
    leaseMs: 60_000,
    appVersion: 'x',
    workspaceId: 'ws_1',
    partSize: PART,
  })
  assert.equal(failed.ran && failed.error, 'storage unavailable')
  const [afterFailure] = await db.select().from(tables.workspaceExports).where(eq(tables.workspaceExports.id, row.id))
  assert.equal(afterFailure!.attempts, 1)
  assert.equal(afterFailure!.leaseUntil, null, 'the lease is given back')
  const { result } = await runToEnd(db, memory.store, row.id, Number.POSITIVE_INFINITY)
  assert.equal(result.ran && result.status, 'done')
  const { entries } = await readZip(memory.blobs.get(row.pathname)!)
  assert.equal(ndjson(entries.get('tables/tickets.ndjson')!).length, 30)

  // Storage that keeps failing: the export gives up and its upload and step files go.
  const second = await queueExport(db, { via: 'admin', requestedById: null, pathnameFor: (p) => p })
  let n = 0
  await runExportStep({
    database: db,
    store: memory.store,
    exportId: second.row.id,
    shouldYield: () => n++ >= 3,
    leaseMs: 60_000,
    appVersion: 'x',
    workspaceId: 'ws_1',
    partSize: PART,
  })
  memory.setFailUploads(1_000)
  for (let i = 0; i < EXPORT_MAX_ATTEMPTS; i++)
    await runExportStep({
      database: db,
      store: memory.store,
      exportId: second.row.id,
      shouldYield: () => false,
      leaseMs: 60_000,
      appVersion: 'x',
      workspaceId: 'ws_1',
      partSize: PART,
    })
  const [gaveUp] = await db.select().from(tables.workspaceExports).where(eq(tables.workspaceExports.id, second.row.id))
  assert.equal(gaveUp!.status, 'failed')
  assert.match(gaveUp!.error!, /Stopped after 5 failed attempts: storage unavailable/)
  assert.equal(memory.uploads.size, 0, 'the upload was aborted')
  assert.deepEqual(
    [...memory.blobs.keys()].filter((k) => k.includes('.work/')),
    [],
    'step files removed',
  )
})

test('housekeeping deletes expired archives and gives up stuck exports', async () => {
  const db = await database()
  const memory = memoryStore()
  const { row } = await queueExport(db, { via: 'admin', requestedById: null, pathnameFor: (p) => p })
  await runToEnd(db, memory.store, row.id, Number.POSITIVE_INFINITY)
  assert.ok(memory.blobs.has(row.pathname))
  assert.deepEqual(await pruneExports(db, memory.store), { expired: 0, stuck: 0 })
  const later = Date.now() + EXPORT_TTL_MS + 1
  const stuck = await queueExport(db, {
    via: 'admin',
    requestedById: null,
    pathnameFor: (p) => p,
    now: Date.now() - 4 * 86_400_000,
  })
  assert.deepEqual(await pruneExports(db, memory.store, later), { expired: 1, stuck: 1 })
  assert.ok(!memory.blobs.has(row.pathname))
  const rows = await db.select().from(tables.workspaceExports)
  assert.deepEqual(
    rows.map((r) => [r.id, r.status]).sort(),
    [
      [row.id, 'expired'],
      [stuck.row.id, 'failed'],
    ].sort(),
  )
  // A month on, the rows go too.
  await pruneExports(db, memory.store, Date.now() + 40 * 86_400_000)
  assert.equal((await db.select().from(tables.workspaceExports)).length, 0)
})

test('export pathnames sort by time', () => {
  assert.equal(exportPathname('exp_x', new Date('2026-12-10T08:09:10.123Z')), 'exports/20261210T080910Z-exp_x.zip')
})

// ---------------------------------------------------------------------------------------------------------------------
// Control tokens for the export endpoints
// ---------------------------------------------------------------------------------------------------------------------

test('control tokens: `export` is an audience of its own', async () => {
  assert.ok(CONTROL_AUDIENCES.includes('export'))
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const publicKeys = base64UrlEncode(await crypto.subtle.exportKey('raw', pair.publicKey))
  const enc = (value: unknown) => base64UrlEncode(new TextEncoder().encode(JSON.stringify(value)))
  const sign = async (payload: unknown) => {
    const head = enc({ alg: 'EdDSA', typ: CONTROL_TYP })
    const body = enc(payload)
    const sig = await crypto.subtle.sign(
      { name: 'Ed25519' },
      pair.privateKey,
      new TextEncoder().encode(`${head}.${body}`),
    )
    return `${head}.${body}.${base64UrlEncode(sig)}`
  }
  const now = Math.floor(Date.now() / 1000)
  const claims = (aud: string) => ({
    workspaceId: 'ws_1',
    aud,
    jti: `ctl_${crypto.randomUUID()}`,
    iat: now,
    exp: now + 120,
  })
  const check = async (aud: string, audience: 'usage' | 'cron' | 'export') => {
    const result = await verifyControlToken(await sign(claims(aud)), { audience, publicKeys, workspaceId: 'ws_1' })
    return result.ok ? 'ok' : result.reason
  }
  assert.equal(await check('export', 'export'), 'ok')
  assert.equal(await check('usage', 'export'), 'audience', 'a usage token does not start exports')
  assert.equal(await check('export', 'usage'), 'audience', 'an export token does not read usage')
  assert.equal(await check('export', 'cron'), 'audience')
})
