import type { H3Event } from 'h3'
import { eq, inArray } from 'drizzle-orm'
import { db, schema } from 'hub:db'
import { translateSyncedLinks } from '../../shared/utils/github-links'

export async function githubContextLinks(event: H3Event, text: string, direction: 'github' | 'ticketer') {
  if (!text.includes('http')) return text
  const origin = (await knownSiteOrigin()) ?? siteOrigin(event)
  const rows = await db.select({
    taskId: schema.tasks.id,
    projectKey: schema.projects.key,
    taskNumber: schema.tasks.number,
    githubUrl: schema.taskGithub.url,
  }).from(schema.taskGithub)
    .innerJoin(schema.tasks, eq(schema.tasks.id, schema.taskGithub.taskId))
    .innerJoin(schema.projects, eq(schema.projects.id, schema.tasks.projectId))
  const candidates = rows.filter(row => text.includes(row.githubUrl) || text.includes(`/projects/${row.projectKey}`))
  if (!candidates.length) return text
  const comments = await db.select({ id: schema.taskComments.id, taskId: schema.taskComments.taskId, githubId: schema.taskComments.githubCommentId })
    .from(schema.taskComments).where(inArray(schema.taskComments.taskId, candidates.map(row => row.taskId)))
  return translateSyncedLinks(text, origin, candidates.map(row => ({
    ...row,
    comments: comments.filter(comment => comment.taskId === row.taskId && comment.githubId !== null)
      .map(comment => ({ id: comment.id, githubId: comment.githubId! })),
  })), direction)
}
