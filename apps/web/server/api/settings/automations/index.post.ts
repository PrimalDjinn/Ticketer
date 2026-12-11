import { ulid } from 'ulid'
import { db, schema } from 'hub:db'

export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const input = await readValidatedBody(event, automationBody.parse)
  await assertCanAddAutomation(event)
  await checkAutomationPeople(input.actions)
  const [row] = await db
    .insert(schema.automations)
    .values({ id: `au_${ulid().toLowerCase()}`, ...input, createdById: admin.id })
    .returning()
  await audit(event, 'automation.created', { type: 'automation', id: row!.id, name: row!.name }, { name: row!.name, enabled: row!.enabled, trigger: row!.trigger })
  return toAutomationDTO(row!)
})
