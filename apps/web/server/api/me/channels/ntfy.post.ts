/** Adds an ntfy topic. Ticketer sends a six-digit code to it; the topic works once the code is confirmed. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const input = await readValidatedBody(event, ntfyBody.parse)
  const { allowed } = await hitRateLimit(`ntfy-add:${user.id}`, 10, 60 * 60_000)
  if (!allowed) throw createError({ status: 429, message: 'Too many topics added. Try again in an hour.' })
  return toUserChannelDTO(await addNtfyChannel(event, user.id, input))
})
