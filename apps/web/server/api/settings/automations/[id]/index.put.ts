import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Replaces a rule. Its run count stays; its last error is cleared. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, automationParams.parse)
  const input = await readValidatedBody(event, automationBody.parse)
  await checkAutomationPeople(input.actions)
  const [row] = await db
    .update(schema.automations)
    .set({ ...input, lastError: null, lastErrorAt: null, updatedAt: new Date() })
    .where(eq(schema.automations.id, id))
    .returning()
  if (!row) throw createError({ status: 404, message: 'Automation not found' })
  return toAutomationDTO(row)
})
