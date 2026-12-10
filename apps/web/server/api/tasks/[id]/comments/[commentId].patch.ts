import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

export const body = z.object({ body: z.string().trim().max(10_000) })

/**
 * Edits the text of your own task comment (nobody edits other people's words, admins included). Comments that came
 * from GitHub are edited on GitHub. If the comment was posted to GitHub, the copy there is updated too.
 */
export default defineEventHandler(async (event) => {
  const user = await requireEditor(event)
  const { id, commentId } = await getValidatedRouterParams(event, commentParams.parse)
  const input = await readValidatedBody(event, body.parse)
  const comment = await db.query.taskComments.findFirst({ where: eq(schema.taskComments.id, commentId) })
  if (!comment || comment.taskId !== id) throw createError({ status: 404, message: 'Comment not found' })
  if (comment.externalAuthor) throw createError({ status: 403, message: 'Comments from GitHub can only be edited on GitHub' })
  if (comment.authorId !== user.id) throw createError({ status: 403, message: 'You can only edit your own comments' })
  if (await isRemovedComment('task', comment)) throw createError({ status: 409, message: 'This comment was deleted' })
  if (!input.body && (await isRemovedComment('task', { id: comment.id, body: '' }))) {
    throw createError({ status: 400, message: 'Write a comment or attach a document' })
  }

  if (input.body === comment.body) return (await toTaskCommentDTOs([comment]))[0]
  const [updated] = await db
    .update(schema.taskComments)
    .set({ body: input.body, editedAt: new Date() })
    .where(eq(schema.taskComments.id, commentId))
    .returning()
  const [dto] = await toTaskCommentDTOs([updated!])
  publishTask(event, { type: 'task.comment.updated', body: { ...dto!, taskId: id } })
  pushCommentEdit(event, commentId, user.name)
  return dto
})
