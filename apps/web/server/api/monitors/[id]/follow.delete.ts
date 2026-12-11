import { and, eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Stop following a monitor. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, monitorParams.parse)
  await db
    .delete(schema.monitorFollowers)
    .where(and(eq(schema.monitorFollowers.monitorId, id), eq(schema.monitorFollowers.userId, user.id)))
  return { following: false }
})
