import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.coerce.number().int().positive() })

/** Unlinks one of my channels. A Telegram chat keeps the bot; it just stops getting pages. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  await ownChannel(user.id, id)
  await db.delete(schema.userChannels).where(eq(schema.userChannels.id, id))
  return { ok: true }
})
