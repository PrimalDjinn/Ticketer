import type { H3Event } from 'h3'
import { desc, eq } from 'drizzle-orm'
import { deriveSecret } from 'nuxt/server'
import { blob } from 'hub:blob'
import { db, schema } from 'hub:db'
import { version as appVersion } from '../../package.json'
import { nextExportId, pruneExports, queueExport, runExportStep, type ExportStore } from './export/archive'

/**
 * Whole-workspace exports, wired to the app: blob storage, the request's runtime, signed download links and the audit
 * log. The archive itself is built in server/utils/export/. Docs: apps/docs/admin/export-data.md.
 */
const log = useLogger('export')

/** A download link works this long. */
export const EXPORT_LINK_TTL_MS = 15 * 60_000

/** NuxtHub's blob storage as the export needs it. */
export function exportStore(): ExportStore {
  return {
    async get(key) {
      const data = await blob.get(key)
      return data ? new Uint8Array(await data.arrayBuffer()) : null
    },
    async put(key, body, contentType) {
      await blob.put(key, body, { contentType })
    },
    async del(keys) {
      if (keys.length) await blob.del(keys)
    },
    async createMultipartUpload(key, contentType) {
      return (await blob.createMultipartUpload(key, { contentType })).uploadId
    },
    async uploadPart(key, uploadId, partNumber, body) {
      const upload = await blob.resumeMultipartUpload(key, uploadId)
      return upload.uploadPart(partNumber, body)
    },
    async completeMultipartUpload(key, uploadId, parts) {
      const upload = await blob.resumeMultipartUpload(key, uploadId)
      await upload.complete(parts)
    },
    async abortMultipartUpload(key, uploadId) {
      const upload = await blob.resumeMultipartUpload(key, uploadId)
      await upload.abort()
    },
  }
}

/** Workers have tight per-invocation limits; Node can keep going. */
function onWorkers() {
  return typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers'
}

/**
 * Works on exports for up to `budgetMs`: on Workers about 20 seconds per call (the every-minute job carries on), on
 * Node until the export is done.
 */
export async function workOnExports(options: { exportId?: string; budgetMs?: number } = {}) {
  const workers = onWorkers()
  const budgetMs = options.budgetMs ?? (workers ? 20_000 : 10 * 60_000)
  const deadline = Date.now() + budgetMs
  const m = managedConfig()
  const store = exportStore()
  let steps = 0
  let finished = 0
  let failed = 0
  while (Date.now() < deadline) {
    const id = options.exportId ?? (await nextExportId(db))
    if (!id) break
    const result = await runExportStep({
      database: db,
      store,
      exportId: id,
      shouldYield: () => Date.now() >= deadline,
      leaseMs: budgetMs + 2 * 60_000,
      appVersion,
      workspaceId: m.managed ? m.workspaceId : null,
    })
    if (!result.ran) break
    steps++
    if (result.status === 'done') finished++
    if (result.status === 'failed') failed++
    if (result.error) log.warn('export step failed', { id, error: result.error })
    if (result.status !== 'running' || result.error) break
  }
  // Counts only: the scheduled-run report goes to the control plane.
  return { steps, finished, failed }
}

/** Hourly housekeeping (the reminders job): deletes expired archives. */
export async function pruneWorkspaceExports() {
  return pruneExports(db, exportStore())
}

/**
 * Starts an export, or returns the one in progress. The first step starts straight away in the background; the
 * every-minute job continues it.
 */
export async function startWorkspaceExport(
  event: H3Event,
  input: { via: 'admin' | 'control'; requestedById: string | null },
) {
  const { row, created } = await queueExport(db, { ...input, pathnameFor: storedBlobPath })
  if (created) {
    await audit(event, 'workspace.export_started', { type: 'export', id: row.id }, { via: input.via })
    event.waitUntil(workOnExports({ exportId: row.id }).catch((error) => log.error('export failed to start', error)))
  }
  return { row, created }
}

let linkKey: Promise<CryptoKey> | undefined

function key() {
  // The label keeps the project's former name: changing it would change the derived key.
  linkKey ??= deriveSecret('ticketer:export-link').then((hex) => {
    const raw = new Uint8Array(hex.match(/../g)!.map((byte) => parseInt(byte, 16)))
    return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
  })
  return linkKey.catch((error) => {
    linkKey = undefined
    throw error
  })
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const fromB64url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const linkMessage = (exportId: string, subject: string, expiry: number) =>
  new TextEncoder().encode(`export:${exportId}.${subject}.${expiry}`)

/**
 * A download token for one export: `<subject>.<expiry>.<signature>`, an HMAC under a key derived from the app secret.
 * `subject` is the admin's user id, or `control` for the control plane. Stateless, so it works across isolates.
 */
export async function signExportLink(exportId: string, subject: string, now = Date.now()) {
  const expiry = now + EXPORT_LINK_TTL_MS
  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', await key(), linkMessage(exportId, subject, expiry)),
  )
  return { token: `${subject}.${expiry}.${b64url(signature)}`, expiresAt: new Date(expiry) }
}

/** Who a download token was made for, if it is genuine, unexpired and for this export. */
export async function exportLinkSubject(exportId: string, token: string) {
  const match = token.match(/^([0-9A-Za-z]{1,40})\.(\d{13})\.([A-Za-z0-9_-]{43})$/)
  if (!match) return null
  const [, subject, expiry, signature] = match
  if (Number(expiry) < Date.now()) return null
  try {
    const valid = await crypto.subtle.verify(
      'HMAC',
      await key(),
      fromB64url(signature!),
      linkMessage(exportId, subject!, Number(expiry)),
    )
    return valid ? subject! : null
  } catch {
    return null
  }
}

export function exportFileName(row: { pathname: string }) {
  return row.pathname.split('/').pop()!
}

/** The full download address of a finished export, signed for `subject`. */
export async function exportDownloadUrl(event: H3Event, row: { id: string; pathname: string }, subject: string) {
  const { token, expiresAt } = await signExportLink(row.id, subject)
  return {
    url: publicUrl(
      event,
      `/exports/${row.id}/${encodeURIComponent(exportFileName(row))}?t=${encodeURIComponent(token)}`,
    ),
    expiresAt,
  }
}

type ExportRow = typeof schema.workspaceExports.$inferSelect

/** An export as Settings → Export data and the control plane see it. */
export async function toExportDTO(event: H3Event, row: ExportRow, subject: string | null) {
  const downloadable = row.status === 'done' && !!row.expiresAt && row.expiresAt.getTime() > Date.now()
  return {
    id: row.id,
    status: row.status,
    via: row.via,
    progress: row.progress,
    size: row.size,
    error: row.status === 'failed' ? row.error : null,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    expiresAt: row.expiresAt,
    fileName: exportFileName(row),
    download: downloadable && subject ? await exportDownloadUrl(event, row, subject) : null,
  }
}

/** The control plane's view: the same, plus `exportId` and the archive's key in the bucket while it can be downloaded. */
export async function controlExportDTO(event: H3Event, row: ExportRow) {
  const dto = await toExportDTO(event, row, 'control')
  return { ...dto, exportId: dto.id, key: dto.download ? row.pathname : null }
}

export async function listWorkspaceExports(limit = 10) {
  return db.select().from(schema.workspaceExports).orderBy(desc(schema.workspaceExports.createdAt)).limit(limit)
}

export async function findWorkspaceExport(id: string) {
  const [row] = await db.select().from(schema.workspaceExports).where(eq(schema.workspaceExports.id, id)).limit(1)
  return row ?? null
}

interface R2Like {
  get(key: string): Promise<{ body: ReadableStream; size: number } | null>
}

/**
 * The stored archive as a stream, without loading it into memory: R2's object body on Workers; on Node, a read stream
 * of the file under the blob directory. Falls back to NuxtHub's blob.get (in memory) for other drivers.
 */
export async function openExportStream(
  event: H3Event,
  pathname: string,
): Promise<{ body: ReadableStream; size: number } | null> {
  const driver = (blob as unknown as { driver?: { name?: string; options?: { dir?: string; binding?: string } } })
    .driver
  if (driver?.name === 'cloudflare-r2') {
    const env = (event.context.cloudflare?.env ?? (globalThis as { __env__?: Record<string, unknown> }).__env__) as
      Record<string, unknown> | undefined
    const bucket = env?.[driver.options?.binding ?? 'BLOB'] as R2Like | undefined
    if (bucket) {
      const object = await bucket.get(pathname)
      return object ? { body: object.body, size: object.size } : null
    }
  }
  if (driver?.name === 'fs' && driver.options?.dir && !onWorkers()) {
    // Node only (the driver is `fs` only there); unenv stubs these on Workers.
    // oxlint-disable-next-line no-restricted-imports
    const fs = await import('node:fs')
    // oxlint-disable-next-line no-restricted-imports
    const { join, resolve } = await import('node:path')
    // oxlint-disable-next-line no-restricted-imports
    const { Readable } = await import('node:stream')
    const root = resolve(driver.options.dir)
    const file = resolve(join(root, pathname))
    if (!file.startsWith(`${root}/`)) return null
    const stat = await fs.promises.stat(file).catch(() => null)
    if (!stat?.isFile()) return null
    return { body: Readable.toWeb(fs.createReadStream(file)) as unknown as ReadableStream, size: stat.size }
  }
  const data = await blob.get(pathname)
  return data ? { body: data.stream(), size: data.size } : null
}
