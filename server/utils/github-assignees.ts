import type { H3Event } from 'h3'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'
import { githubIssueAssignees, incomingGithubAssignee, outgoingGithubAssignees } from '../../shared/utils/github-assignees'

function assignablePeople() {
  return and(eq(schema.users.isGuest, false), inArray(schema.users.role, [...STAFF_ROLES]), isNull(schema.users.botAppId))
}

export async function githubAssigneeMember(id: string) {
  return db.query.users.findFirst({ where: and(eq(schema.users.id, id), assignablePeople()), columns: { id: true } })
}

export async function githubAssigneeMembers(config: GithubConfig) {
  const identities = schema.githubAssigneeIdentities
  const rows = await db.select({ accountId: identities.accountId, userId: identities.userId }).from(identities)
    .innerJoin(schema.users, eq(schema.users.id, identities.userId))
    .where(and(eq(identities.apiUrl, config.apiUrl), assignablePeople()))
  return new Map(rows.map(({ accountId, userId }) => [accountId, userId]))
}

const assignments = z.object({ assignees: githubIssueAssignees })
type IssuePath = { installationId: number; repoId: number; issueNumber: number }

export async function readGithubAssignees(config: GithubConfig, issue: IssuePath) {
  const data = await asInstallation<unknown>(config, issue.installationId, `/repositories/${issue.repoId}/issues/${issue.issueNumber}`)
  return assignments.parse(data).assignees
}

export async function pushGithubAssignees(config: GithubConfig, issue: IssuePath, taskId: number) {
  const members = await githubAssigneeMembers(config)
  if (!members.size) return
  const path = `/repositories/${issue.repoId}/issues/${issue.issueNumber}/assignees`
  const loadAssignee = () => db.query.tasks.findFirst({ where: eq(schema.tasks.id, taskId), columns: { assigneeId: true } })

  for (let attempt = 0; attempt < 3; attempt++) {
    const assigned = await readGithubAssignees(config, issue)
    const task = await loadAssignee()
    if (!task) return
    const change = outgoingGithubAssignees(assigned, members, task.assigneeId)
    if (!change || (change.add === undefined && !change.remove.length)) return

    if (change.add !== undefined) {
      const login = await githubLoginById(config, issue.installationId, change.add)
      const result = assignments.parse(await asInstallation<unknown>(config, issue.installationId, path, { method: 'POST', body: { assignees: [login] } }))
      // GitHub silently skips accounts that cannot be assigned. Keep the previous assignee if the new one was refused.
      if (!result.assignees.some(({ id }) => id === change.add)) throw new Error(`GitHub could not assign ${login} to issue #${issue.issueNumber}`)
    }
    if (change.remove.length) {
      const result = assignments.parse(await asInstallation<unknown>(config, issue.installationId, path, {
        method: 'DELETE', body: { assignees: change.remove.map(({ login }) => login) },
      }))
      if (change.remove.some(({ id }) => result.assignees.some((assignee) => assignee.id === id))) {
        throw new Error(`GitHub could not remove mapped assignees from issue #${issue.issueNumber}`)
      }
    }

    // If a newer Ticketer edit landed during our writes, send that assignment instead of leaving a stale one behind.
    const latest = await loadAssignee()
    if (!latest || latest.assigneeId === task.assigneeId) return
  }
  throw new Error(`Task ${taskId} kept changing during GitHub assignee sync`)
}

export async function applyGithubAssignee(
  event: H3Event, config: GithubConfig, issue: IssuePath, task: typeof schema.tasks.$inferSelect,
  by: string, ref: string, href: string,
) {
  const members = await githubAssigneeMembers(config)
  if (!members.size) return 'ignored: no mapped assignees'
  // GitHub deliveries can arrive out of order. Read the current issue rather than applying a stale webhook snapshot.
  const assigned = await readGithubAssignees(config, issue)
  const target = incomingGithubAssignee(assigned.map(({ id }) => id), members, task.assigneeId)
  if (target === undefined) return 'no change'
  const currentAssignee = task.assigneeId === null ? isNull(schema.tasks.assigneeId) : eq(schema.tasks.assigneeId, task.assigneeId)
  const [updated] = await db.update(schema.tasks).set({ assigneeId: target, updatedAt: new Date() })
    .where(and(eq(schema.tasks.id, task.id), currentAssignee))
    .returning({ id: schema.tasks.id })
  if (!updated) return 'ignored: task assignment changed during sync'

  const names = await namesFor([task.assigneeId, target])
  const name = target ? names.get(target) : null
  await recordActivity(task.id, null, [{ field: 'assignee', from: task.assigneeId ? names.get(task.assigneeId) : null, to: name }])
  publishTask(event, { type: 'task.updated', body: await taskDTO(task.id) })
  if (target) {
    await followTask(event, task.id, [target])
    await notify(event, target, { type: 'task', message: `${by} assigned you ${ref} on GitHub: ${task.title}`, link: href })
  }
  const action = target ? `assigned ${ref} to ${name ?? 'a teammate'}` : `unassigned ${ref}`
  await notifyTaskFollowers(event, task.id, '', { type: 'task', message: `${by} ${action} on GitHub: ${task.title}`, link: href }, [target])
  return `assignee of ${ref} updated`
}
