import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  await db.delete(schema.alertChannels).where(eq(schema.alertChannels.id, id))
  return { ok: true }
})
