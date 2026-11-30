import { desc } from 'drizzle-orm'
import { db, schema } from 'hub:db'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const rows = await db.select().from(schema.apps).orderBy(desc(schema.apps.createdAt))
  return { apps: await appsWithBots(rows), scopes: API_SCOPES, events: WEBHOOK_EVENTS, extensionTypes: EXTENSION_TYPES }
})
