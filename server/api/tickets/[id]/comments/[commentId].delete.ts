import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * Deletes a comment: yours, or anyone's as an admin. A comment with replies stays as a "removed" placeholder so the
 * replies (often other people's) stay; see server/utils/comments.ts.
 */
export default defineEventHandler(async (event) => {
  const user = await ticketViewer(event)
  const { id, commentId } = await getValidatedRouterParams(event, commentParams.parse)
  const ticket = await loadTicketFor(user, id)
  const all = await db
    .select({ id: schema.comments.id, parentId: schema.comments.parentId, internal: schema.comments.internal, authorId: schema.comments.authorId })
    .from(schema.comments)
    .where(eq(schema.comments.ticketId, id))
  const comment = all.find((c) => c.id === commentId)
  const outsideVisible = new Set(visibleComments(all).map((c) => c.id))
  if (!comment || (!isInternal(user) && !outsideVisible.has(commentId))) throw createError({ status: 404, message: 'Comment not found' })
  if (comment.authorId !== user.id && !user.isAdmin) throw createError({ status: 403, message: 'You can only delete your own comments' })

  const result = await removeComment(event, 'ticket', id, commentId)
  if (!result.changed) return { ok: true, kept: result.kept, deleted: result.deleted }

  // Outside people only hear about comments they could see.
  const outside = (await outsideAudience(ticket)).map(channels.user)
  const removals = [{ id: commentId, kept: result.kept }, ...result.deleted.filter((d) => d !== commentId).map((d) => ({ id: d, kept: false }))]
  for (const removal of removals) {
    const internal = !outsideVisible.has(removal.id)
    publish(event, internal ? channels.members : [channels.members, ...outside], {
      type: 'comment.deleted',
      body: { ...removal, ticketId: id, internal },
    })
  }
  if (ticket.visibility === 'public' && outsideVisible.has(commentId)) await broadcastPublicIssue(event, ticket, 'updated')
  return { ok: true, kept: result.kept, deleted: result.deleted }
})
