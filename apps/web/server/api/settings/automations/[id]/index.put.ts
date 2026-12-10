import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Replaces a rule. Its run count stays; its last error is cleared. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, automationParams.parse)
  const input = await readValidatedBody(event, automationBody.parse)
  await checkAutomationPeople(input.actions)
  const before = await db.query.automations.findFirst({ where: eq(schema.automations.id, id) })
  const [row] = await db
    .update(schema.automations)
    .set({ ...input, lastError: null, lastErrorAt: null, updatedAt: new Date() })
    .where(eq(schema.automations.id, id))
    .returning()
  if (!row) throw createError({ status: 404, message: 'Automation not found' })
  const view = (r: typeof before) => (r ? { name: r.name, enabled: r.enabled, trigger: r.trigger, conditions: r.conditions, actions: r.actions } : null)
  const changes = auditChanges(view(before), view(row))
  if (changes.changed?.length) await audit(event, 'automation.updated', { type: 'automation', id, name: row.name }, changes)
  return toAutomationDTO(row)
})
