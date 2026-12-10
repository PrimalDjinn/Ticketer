import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Turns a rule on or off. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, automationParams.parse)
  const { enabled } = await readValidatedBody(event, automationPatch.parse)
  const before = await db.query.automations.findFirst({ where: eq(schema.automations.id, id), columns: { enabled: true } })
  const [row] = await db.update(schema.automations).set({ enabled, updatedAt: new Date() }).where(eq(schema.automations.id, id)).returning()
  if (!row) throw createError({ status: 404, message: 'Automation not found' })
  if (before?.enabled !== enabled) await audit(event, enabled ? 'automation.enabled' : 'automation.disabled', { type: 'automation', id, name: row.name })
  return toAutomationDTO(row)
})
