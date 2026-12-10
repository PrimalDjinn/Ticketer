import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/** The last 50 deliveries to the app's webhook. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.string().max(40) }).parse)
  const hook = await db.query.webhooks.findFirst({ where: eq(schema.webhooks.appId, id) })
  return hook ? recentDeliveries(hook.id) : []
})
