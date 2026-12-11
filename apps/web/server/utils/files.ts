import type { H3Event } from 'h3'
import { blob } from 'hub:blob'
import { db, schema } from 'hub:db'
import { eq, type SQL } from 'drizzle-orm'
import { ulid } from 'ulid'
import type { z } from 'zod'

type Owner = { ticketId: number } | { commentId: number } | { messageId: number } | { taskId: number } | { taskCommentId: number } | { conversationMessageId: number }

/** Reads every `File` sent under `field` in a multipart body, plus the plain text fields. */
export async function readMultipart(event: H3Event, field = 'files') {
  const form = (getRequestHeader(event, 'content-type') ?? '').includes('application/json') ? await jsonAsForm(event) : await readFormData(event)
  const files = form.getAll(field).filter((v): v is File => typeof v !== 'string' && v.size > 0)
  if (files.length > UPLOAD_LIMITS.maxFiles) {
    throw createError({ status: 400, message: `Attach at most ${UPLOAD_LIMITS.maxFiles} files` })
  }
  for (const file of files) {
    ensureBlob(file, { maxSize: UPLOAD_LIMITS.maxSize })
  }
  // Refused before anything is saved when the plan's storage is used up (managed mode; checked again when stored).
  if (files.length) await assertStorageFor(event, files.reduce((n, file) => n + file.size, 0))
  const text = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value : undefined
  }
  return { files, text, form }
}

/**
 * Validates the text fields read by `readMultipart`. An invalid value is the caller's mistake, so it answers 400
 * `Validation Error` listing each problem, like h3's validated readers (a bare `shape.parse` would answer 500).
 */
export function parseFormFields<T extends z.ZodType>(shape: T, value: unknown): z.output<T> {
  const parsed = shape.safeParse(value)
  if (parsed.success) return parsed.data
  const problems = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
  throw createError({ status: 400, statusMessage: 'Validation Error', message: `Invalid ${problems.join('; ')}` })
}

/**
 * A JSON body as form fields, for API callers (`/api/v1`) of handlers that take uploads: strings as they are, numbers
 * and booleans as text, arrays as repeated fields (`mentions: ["a", "b"]`). No files.
 */
async function jsonAsForm(event: H3Event) {
  const body = await readBody<unknown>(event)
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw createError({ status: 400, message: 'Send a JSON object' })
  const form = new FormData()
  for (const [name, value] of Object.entries(body)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item === null || item === undefined) continue
      form.append(name, typeof item === 'object' ? JSON.stringify(item) : String(item))
    }
  }
  return form
}

function safeName(name: string) {
  const cleaned = name.normalize('NFKC').replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '_').slice(-120)
  return cleaned || 'file'
}

/**
 * Stores files in blob storage under `folder/` and records them as attachments of `owner`. Blobs are written first;
 * if recording fails they are removed again so storage never holds orphans the database does not know about.
 */
export async function storeAttachments(folder: string, files: File[], owner: Owner, uploaderId: string) {
  if (!files.length) return []
  const total = files.reduce((n, file) => n + file.size, 0)
  // Managed mode: the plan's storage (no limit when self-hosted).
  await assertStorageFor(undefined, total)
  const stored: (typeof schema.attachments.$inferInsert)[] = []
  try {
    for (const file of files) {
      const contentType = file.type || 'application/octet-stream'
      const pathname = await putBlob(`${folder}/${ulid()}-${safeName(file.name)}`, file, { contentType })
      stored.push({ pathname, name: file.name || 'file', contentType, size: file.size, uploaderId, ...owner })
    }
    const rows = await inChunks(stored, rowsPerInsert(schema.attachments), (part) => db.insert(schema.attachments).values(part).returning())
    await addStorageUsage(total)
    return rows
  } catch (error) {
    await blob.del(stored.map((s) => s.pathname)).catch(() => {})
    throw error
  }
}

/**
 * Removes attachment rows matching `where` and returns their stored paths, so the caller can delete the files once the
 * owning rows are gone. Explicit on purpose: some attachment foreign keys were added by `ALTER TABLE` migrations, which
 * created them without ON DELETE CASCADE on existing databases, so the parent's delete would otherwise be refused.
 */
export async function takeAttachments(where: SQL | undefined) {
  if (!where) return []
  const rows = await db.delete(schema.attachments).where(where).returning({ pathname: schema.attachments.pathname, size: schema.attachments.size })
  await addStorageUsage(-rows.reduce((n, r) => n + (r.size ?? 0), 0))
  return rows.map((r) => r.pathname)
}

export async function deleteBlobs(pathnames: string[]) {
  if (pathnames.length) await blob.del(pathnames).catch((error) => useLogger('files').error('blob delete failed', error))
}

export function toAttachmentDTO(a: typeof schema.attachments.$inferSelect): AttachmentDTO {
  return {
    id: a.id,
    name: a.name,
    contentType: a.contentType,
    size: a.size,
    url: sitePath(`/files/${a.id}/${encodeURIComponent(a.name)}`),
    createdAt: a.createdAt,
  }
}

export async function attachmentsFor(column: 'ticketId' | 'commentId' | 'messageId' | 'taskId' | 'taskCommentId' | 'conversationMessageId', ids: number[]) {
  const map = new Map<number, AttachmentDTO[]>()
  if (!ids.length) return map
  const rows = await db.select().from(schema.attachments).where(inList(schema.attachments[column], ids))
  for (const row of rows) {
    const key = row[column]!
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(toAttachmentDTO(row))
  }
  return map
}

/**
 * Whether `user` (null: a visitor without a session) may download an attachment: anyone for files of public tickets
 * (and their public replies), otherwise the people who can see what it is attached to. Pass a user with a fresh role.
 */
export async function attachmentVisibleTo(user: TicketViewer | null, file: typeof schema.attachments.$inferSelect) {
  if (file.ticketId) {
    if (!(await loadTicketFor(user, file.ticketId).catch(() => null))) return false
  } else if (file.commentId) {
    const comment = await db.query.comments.findFirst({ where: eq(schema.comments.id, file.commentId), columns: { ticketId: true } })
    if (!comment) return false
    const ticket = await loadTicketFor(user, comment.ticketId).catch(() => null)
    if (!ticket) return false
    // Internal notes (and anything under one) are for the team only.
    if (!isInternal(user)) {
      const thread = await db
        .select({ id: schema.comments.id, parentId: schema.comments.parentId, internal: schema.comments.internal })
        .from(schema.comments)
        .where(eq(schema.comments.ticketId, ticket.id))
      if (!visibleComments(thread).some((c) => c.id === file.commentId)) return false
    }
  } else if (file.conversationMessageId) {
    if (!user) return false
    if (!isInternal(user)) {
      const [row] = await db
        .select({ customerId: schema.conversations.customerId, internal: schema.conversationMessages.internal })
        .from(schema.conversationMessages)
        .innerJoin(schema.conversations, eq(schema.conversationMessages.conversationId, schema.conversations.id))
        .where(eq(schema.conversationMessages.id, file.conversationMessageId))
      if (!row || row.internal || row.customerId !== user.id) return false
    }
  } else if (file.taskId || file.taskCommentId) {
    if (!isInternal(user)) return false
  } else if (file.messageId) {
    if (!user) return false
    const message = await db.query.messages.findFirst({ where: eq(schema.messages.id, file.messageId) })
    if (!message || (message.fromId !== user.id && message.toId !== user.id)) return false
  } else {
    return false
  }
  return true
}
