/** undefined means there is no safe change to make to the local single-assignee field. */
export function incomingGithubAssignee(assignedIds: number[], members: ReadonlyMap<number, string>, current: string | null) {
  const candidates = [...new Set(assignedIds)].flatMap((id) => {
    const member = members.get(id)
    return member ? [member] : []
  })
  if (candidates.includes(current ?? '')) return undefined
  if (candidates.length === 1) return candidates[0]
  if (candidates.length > 1) return undefined
  // An empty list (or only GitHub-only assignees) is not a reason to clear a local-only assignment.
  return current && [...members.values()].includes(current) ? null : undefined
}

export function outgoingGithubAssignees<T extends { id: number }>(
  assigned: T[], members: ReadonlyMap<number, string>, current: string | null,
) {
  const target = [...members].find(([, member]) => member === current)?.[0]
  if (current !== null && target === undefined) return undefined
  return {
    add: target !== undefined && !assigned.some(({ id }) => id === target) ? target : undefined,
    remove: assigned.filter(({ id }) => id !== target && members.has(id)),
  }
}
import { z } from 'zod'

export const githubIssueAssignees = z.array(z.object({ id: z.number().int().positive(), login: z.string().min(1) }))
