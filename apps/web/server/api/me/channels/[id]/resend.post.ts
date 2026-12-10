import { z } from 'zod'

const params = z.object({ id: z.coerce.number().int().positive() })

/** Sends a new confirmation code to a pending ntfy topic. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  const channel = await ownChannel(user.id, id)
  if (channel.provider !== 'ntfy' || channel.state !== 'pending')
    throw createError({ status: 400, message: 'This channel isn’t waiting for a code' })
  const { allowed } = await hitRateLimit(`ntfy-add:${user.id}`, 10, 60 * 60_000)
  if (!allowed) throw createError({ status: 429, message: 'Too many codes. Try again in an hour.' })
  await sendNtfyConfirmation(event, channel)
  return { ok: true }
})
