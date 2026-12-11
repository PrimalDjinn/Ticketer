import { asc } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Monitors with their state and uptime, and 90 days of bars. Team only. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const rows = await db.select().from(schema.monitors).orderBy(asc(schema.monitors.position), asc(schema.monitors.id))
  const [monitors, bars] = await Promise.all([toMonitorDTOs(rows, user.id), dailyBars(rows.map((r) => r.id))])
  return { monitors: monitors.map((m) => ({ ...m, days: bars.get(m.id) ?? [] })) }
})
