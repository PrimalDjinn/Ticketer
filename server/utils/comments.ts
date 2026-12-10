import type { H3Event } from 'h3'
import { and, eq, inArray } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * Deleting and editing comments, shared by ticket comments and task comments.
 *
 * Deleting never takes other people's words with it: a comment with replies stays in the thread as an empty
 * "removed" placeholder (no text, no files) and its replies stay; a comment without replies is deleted. Deleting the
 * last reply under a placeholder also deletes the placeholder (and so on up the thread), so threads don't fill up
 * with empty shells.
 */

type Kind = 'ticket' | 'task'

const tables = {
  ticket: { table: schema.comments, owner: schema.comments.ticketId, files: schema.attachments.commentId },
  task: { table: schema.taskComments, owner: schema.taskComments.taskId, files: schema.attachments.taskCommentId },
} as const

/** Ids among `ids` that have at least one attachment. */
async function withFiles(kind: Kind, ids: number[]) {
  if (!ids.length) return new Set<number>()
  const column = tables[kind].files
  const rows = await db.selectDistinct({ id: column }).from(schema.attachments).where(inArray(column, ids))
  return new Set(rows.map((r) => r.id!))
}

/** A comment readers see as removed: no text and no files left. */
export async function isRemovedComment(kind: Kind, comment: { id: number; body: string }) {
  return !comment.body && !(await withFiles(kind, [comment.id])).has(comment.id)
}

export interface CommentRemovalResult {
  /** The comment stays as a placeholder because it has replies. */
  kept: boolean
  /** Rows actually deleted, leaf first: the comment itself (unless kept) and placeholders left without replies. */
  deleted: number[]
  /** False when nothing changed (deleting a placeholder that is still needed). */
  changed: boolean
}

/**
 * Deletes comment `id` of ticket or task `ownerId` (see the top of this file). Its files are removed from the database
 * here and from storage after the response.
 */
export async function removeComment(event: H3Event, kind: Kind, ownerId: number, id: number): Promise<CommentRemovalResult> {
  const { table, owner, files } = tables[kind]
  const rows = await db.select({ id: table.id, parentId: table.parentId, body: table.body }).from(table).where(eq(owner, ownerId))
  const byId = new Map(rows.map((r) => [r.id, r]))
  const comment = byId.get(id)
  if (!comment) return { kept: false, deleted: [], changed: false }
  const children = (parentId: number) => rows.filter((r) => r.parentId === parentId)

  const kept = children(id).length > 0
  const hadFiles = (await withFiles(kind, [id])).has(id)
  const pathnames = await takeAttachments(eq(files, id))
  event.waitUntil(deleteBlobs(pathnames))
  if (kept) {
    if (!comment.body && !hadFiles) return { kept, deleted: [], changed: false }
    await db.update(table).set({ body: '' }).where(eq(table.id, id))
    return { kept, deleted: [], changed: true }
  }

  // Delete the comment, then any placeholder above it that has no replies left.
  const deleted = [id]
  const gone = new Set(deleted)
  const ancestors: number[] = []
  for (let node = comment.parentId ? byId.get(comment.parentId) : undefined; node; node = node.parentId ? byId.get(node.parentId) : undefined) {
    ancestors.push(node.id)
  }
  const ancestorsWithFiles = await withFiles(kind, ancestors)
  for (const ancestorId of ancestors) {
    const ancestor = byId.get(ancestorId)!
    if (ancestor.body || ancestorsWithFiles.has(ancestorId)) break
    if (children(ancestorId).some((c) => !gone.has(c.id))) break
    deleted.push(ancestorId)
    gone.add(ancestorId)
  }
  await db.delete(table).where(and(eq(owner, ownerId), inArray(table.id, deleted)))
  return { kept, deleted, changed: true }
}

/** Tells the team a task comment was deleted: the comment itself, then any placeholder deleted with it. */
export function publishTaskCommentRemoval(event: H3Event, taskId: number, commentId: number, result: CommentRemovalResult) {
  if (!result.changed) return
  publishTask(event, { type: 'task.comment.deleted', body: { id: commentId, taskId, kept: result.kept } })
  for (const id of result.deleted) if (id !== commentId) publishTask(event, { type: 'task.comment.deleted', body: { id, taskId, kept: false } })
}
