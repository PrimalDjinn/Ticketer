import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  const [row] = await db.delete(schema.alertChannels).where(eq(schema.alertChannels.id, id)).returning({ name: schema.alertChannels.name })
  if (row) await audit(event, 'alert_channel.deleted', { type: 'alert_channel', id, name: row.name })
  return { ok: true }
})
