import { z } from 'zod'

const params = z.object({ id: z.coerce.number().int().positive() })
const body = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the six digits'),
})

/** Confirms an ntfy topic with the code sent to it. Five wrong codes an hour at most. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  const { code } = await readValidatedBody(event, body.parse)
  const { allowed } = await hitRateLimit(`ntfy-confirm:${user.id}`, 5, 60 * 60_000)
  if (!allowed) throw createError({ status: 429, message: 'Too many tries. Try again in an hour.' })
  return toUserChannelDTO(await confirmNtfyChannel(user.id, id, code))
})
