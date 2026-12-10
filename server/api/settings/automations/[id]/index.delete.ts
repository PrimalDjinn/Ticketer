import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, automationParams.parse)
  const [row] = await db.delete(schema.automations).where(eq(schema.automations.id, id)).returning()
  if (row) await audit(event, 'automation.deleted', { type: 'automation', id, name: row.name }, { trigger: row.trigger })
  return { ok: true }
})
