import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, automationParams.parse)
  await db.delete(schema.automations).where(eq(schema.automations.id, id))
  return { ok: true }
})
