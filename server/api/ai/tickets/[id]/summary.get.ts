import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** The cached summary, if any (no model call). */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  await loadTicketFor(user, id)
  const row = await db.query.aiSummaries.findFirst({ where: eq(schema.aiSummaries.ticketId, id) })
  return row ? { body: row.body, createdAt: row.createdAt } : null
})
