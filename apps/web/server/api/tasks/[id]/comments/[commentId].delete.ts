import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * Deletes a task comment: yours, or anyone's as an admin. A comment with replies stays as a "removed" placeholder so
 * the replies stay; see server/utils/comments.ts. A copy already posted to GitHub stays there.
 */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id, commentId } = await getValidatedRouterParams(event, commentParams.parse)
  const comment = await db.query.taskComments.findFirst({ where: eq(schema.taskComments.id, commentId) })
  if (!comment || comment.taskId !== id) throw createError({ status: 404, message: 'Comment not found' })
  if (comment.authorId !== user.id && (await currentRole(user.id)) !== 'admin') {
    throw createError({ status: 403, message: 'You can only delete your own comments' })
  }
  const result = await removeComment(event, 'task', id, commentId)
  publishTaskCommentRemoval(event, id, commentId, result)
  return { ok: true, kept: result.kept, deleted: result.deleted }
})
