import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * Take (Home's one-click claim) lost: someone else has it, or it's no longer open. A 409 that says who, so Home can tell
 * the person and refresh. `assignee` is a teammate's name, which only the team sees (Take is staff-only).
 */
export async function takeConflict(assigneeId: string | null, open: boolean) {
  if (assigneeId) {
    const person = await db.query.users.findFirst({
      where: eq(schema.users.id, assigneeId),
      columns: { id: true, name: true, displayName: true, isGuest: true },
    })
    const name = displayName(person) || 'Someone'
    return createError({
      status: 409,
      message: `${name} took it first`,
      data: { assignee: person ? { id: person.id, name } : null },
    })
  }
  return createError({
    status: 409,
    message: open ? 'Someone else took it' : 'It was closed',
    data: { assignee: null },
  })
}
