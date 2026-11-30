import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/** Renames or turns a channel on or off. To change where it goes, add a new one. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  const input = await readValidatedBody(event, z.object({ name: z.string().trim().min(1).max(80).optional(), enabled: z.boolean().optional() }).parse)
  const [row] = await db.update(schema.alertChannels).set(input).where(eq(schema.alertChannels.id, id)).returning()
  if (!row) throw createError({ status: 404, message: 'Channel not found' })
  return (await toChannelDTOs([row]))[0]
})
