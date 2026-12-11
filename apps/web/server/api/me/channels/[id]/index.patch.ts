import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.coerce.number().int().positive() })
const body = z.object({ severities: z.enum(PAGING_CHANNEL_LEVELS).optional(), enabled: z.boolean().optional() })

/** Which pages one of my channels takes, or turns it off and on. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  const input = await readValidatedBody(event, body.parse)
  await ownChannel(user.id, id)
  const [row] = await db.update(schema.userChannels).set(input).where(eq(schema.userChannels.id, id)).returning()
  return toUserChannelDTO(row!)
})
