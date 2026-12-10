import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** One monitor: the last day's checks and its recent outages. Team only. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, monitorParams.parse)
  const row = await db.query.monitors.findFirst({ where: eq(schema.monitors.id, id) })
  if (!row) throw createError({ status: 404, message: 'Monitor not found' })
  return { monitor: (await toMonitorDTOs([row], user.id))[0], ...(await monitorDetail(id)) }
})
