import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Deletes a monitor and its history. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, monitorParams.parse)
  const [row] = await db.delete(schema.monitors).where(eq(schema.monitors.id, id)).returning({ name: schema.monitors.name })
  if (row) await audit(event, 'monitor.deleted', { type: 'monitor', id, name: row.name })
  return { ok: true }
})
