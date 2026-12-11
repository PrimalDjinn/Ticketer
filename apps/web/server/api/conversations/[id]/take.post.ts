import { and, eq, isNull } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * Take: assign an unassigned, open chat to yourself (Home's Unassigned chats). Conditional, like taking a ticket: the
 * second of two people taking at once gets a 409 that says who has it; taking your own chat again succeeds. The team's
 * views update as when assigning yourself in Chats.
 */
export default defineEventHandler(async (event): Promise<ConversationDTO> => {
  const user = await requireStaff(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  await loadConversationFor(user, id)
  const c = schema.conversations
  const [updated] = await db
    .update(c)
    .set({ assigneeId: user.id })
    .where(and(eq(c.id, id), isNull(c.assigneeId), eq(c.status, 'open')))
    .returning()
  if (!updated) {
    const current = await db.query.conversations.findFirst({ where: eq(c.id, id) })
    if (current?.assigneeId === user.id)
      return (await toConversationDTOs([current], { id: user.id, asCustomer: false }))[0]!
    throw await takeConflict(current?.assigneeId ?? null, current?.status === 'open')
  }
  await broadcastConversation(event, updated)
  return (await toConversationDTOs([updated], { id: user.id, asCustomer: false }))[0]!
})
