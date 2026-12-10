import { eq, inArray, or } from 'drizzle-orm'
import { db, schema } from 'hub:db'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { key } = await getValidatedRouterParams(event, projectKeyParams.parse)
  const project = await loadProject(key)

  // Subqueries rather than id lists: a project's tasks can outnumber D1's bound-parameter limit.
  const taskIds = db.select({ id: schema.tasks.id }).from(schema.tasks).where(eq(schema.tasks.projectId, project.id))
  const commentIds = db.select({ id: schema.taskComments.id }).from(schema.taskComments).where(inArray(schema.taskComments.taskId, taskIds))
  const files = await takeAttachments(or(inArray(schema.attachments.taskId, taskIds), inArray(schema.attachments.taskCommentId, commentIds)))

  // Tasks reference statuses without cascading, so remove them before the project (which cascades statuses).
  await db.delete(schema.tasks).where(eq(schema.tasks.projectId, project.id))
  await db.delete(schema.projects).where(eq(schema.projects.id, project.id))
  event.waitUntil(deleteBlobs(files))
  publish(event, channels.members, { type: 'project.deleted', body: { id: project.id } })
  return { ok: true }
})
