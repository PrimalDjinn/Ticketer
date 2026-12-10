import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Follow a monitor: its outages page you when your paging preferences say **Ones I follow**. Team only. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, monitorParams.parse)
  const monitor = await db.query.monitors.findFirst({ where: eq(schema.monitors.id, id), columns: { id: true } })
  if (!monitor) throw createError({ status: 404, message: 'Monitor not found' })
  await db.insert(schema.monitorFollowers).values({ monitorId: id, userId: user.id }).onConflictDoNothing()
  return { following: true }
})
