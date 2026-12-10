import { asc } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Settings → Automations: the rules, and what the editor offers. Admins only. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const rows = await db.select().from(schema.automations).orderBy(asc(schema.automations.createdAt))
  const projects = await db.select({ id: schema.projects.id, name: schema.projects.name }).from(schema.projects).orderBy(asc(schema.projects.name))
  return {
    automations: rows.map(toAutomationDTO),
    fields: AUTOMATION_FIELDS,
    people: [...(await members()), ...(await agentUsers('assignable'))].map((p) => ({ id: p.id, name: p.name, agent: !!p.agent })),
    projects,
    labels: await allLabels(),
  }
})
