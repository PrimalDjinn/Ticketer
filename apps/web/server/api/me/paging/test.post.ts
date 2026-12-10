import { z } from 'zod'

const body = z.union([
  z.object({ channelId: z.number().int().positive() }),
  z.object({ push: z.enum(['webpush', 'app']) }),
])

/** Sends a test page to one of my channels, my browsers or my phones, and says how it went. Never escalates. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const input = await readValidatedBody(event, body.parse)
  if ('channelId' in input) {
    const channel = await ownChannel(user.id, input.channelId)
    if (channel.state === 'pending')
      throw createError({ status: 400, message: 'Confirm the topic with its code first' })
    await sendPagingTest(event, user.id, { channel })
  } else await sendPagingTest(event, user.id, { push: input.push })
  return { ok: true }
})
