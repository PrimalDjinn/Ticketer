import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

export const body = z.object({ body: z.string().trim().max(10_000) })

/**
 * Edits the text of your own comment (nobody edits other people's words, admins included). Files stay as they are.
 * Editing doesn't notify anyone again.
 */
export default defineEventHandler(async (event) => {
  const user = await ticketViewer(event)
  const { id, commentId } = await getValidatedRouterParams(event, commentParams.parse)
  const ticket = await loadTicketFor(user, id)
  const input = await readValidatedBody(event, body.parse)

  const all = await db
    .select({ id: schema.comments.id, parentId: schema.comments.parentId, internal: schema.comments.internal })
    .from(schema.comments)
    .where(eq(schema.comments.ticketId, id))
  const visible = isInternal(user) ? all : visibleComments(all)
  const comment = await db.query.comments.findFirst({ where: and(eq(schema.comments.id, commentId), eq(schema.comments.ticketId, id)) })
  if (!comment || !visible.some((c) => c.id === commentId)) throw createError({ status: 404, message: 'Comment not found' })
  if (comment.authorId !== user.id) throw createError({ status: 403, message: 'You can only edit your own comments' })
  if (!ticketAccess.reply(user, ticket)) throw createError({ status: 403, message: 'You cannot reply on this ticket' })
  if (comment.internal) {
    if (!ticketAccess.manage(user)) throw createError({ status: 403, message: 'Only the support team can write internal notes' })
    requireApiScope(event, 'notes:write')
  }
  if (await isRemovedComment('ticket', comment)) throw createError({ status: 409, message: 'This comment was deleted' })
  if (!input.body && (await isRemovedComment('ticket', { id: comment.id, body: '' }))) {
    throw createError({ status: 400, message: 'Write a comment or attach a document' })
  }

  if (input.body === comment.body) return (await toCommentDTOs([comment], user))[0]
  const [updated] = await db
    .update(schema.comments)
    .set({ body: input.body, editedAt: new Date() })
    .where(eq(schema.comments.id, commentId))
    .returning()
  await broadcastComment(event, ticket, updated!, 'comment.updated')
  if (ticket.visibility === 'public' && !updated!.internal) await broadcastPublicIssue(event, ticket, 'updated')
  return (await toCommentDTOs([updated!], user))[0]
})
