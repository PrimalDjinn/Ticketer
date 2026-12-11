import { and, eq, isNull } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * Take: assign an unassigned, Open ticket to yourself (Home's Unassigned tickets). The claim is conditional, so two
 * people taking at once can't overwrite each other: the second gets a 409 that says who has it. Taking it again when
 * it's already yours succeeds. Same side effects as assigning yourself on the ticket: you follow it, the team's views
 * update, and an assigned-agent session starts if the ticket has one.
 */
export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  await loadTicketFor(staff, id)
  const t = schema.tickets
  const [updated] = await db
    .update(t)
    .set({ assigneeId: staff.id, updatedAt: new Date() })
    .where(and(eq(t.id, id), isNull(t.assigneeId), eq(t.status, 'Open')))
    .returning()
  if (!updated) {
    const current = await db.query.tickets.findFirst({ where: eq(t.id, id) })
    if (current?.assigneeId === staff.id) return ticketDTO(current, staff)
    throw await takeConflict(current?.assigneeId ?? null, current?.status === 'Open')
  }
  await watchTicket(id, staff.id)
  await broadcastTicket(event, updated, 'ticket.updated')
  await startAgentSessions(event, {
    subject: { type: 'ticket', id },
    userIds: [staff.id],
    trigger: 'assigned',
    by: staff,
  })
  return ticketDTO(updated, staff)
})
