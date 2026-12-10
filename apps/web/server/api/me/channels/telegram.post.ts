/** Starts linking Telegram: a one-time deep link to the instance's bot, valid 10 minutes. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { allowed } = await hitRateLimit(`telegram-link:${user.id}`, 10, 60 * 60_000)
  if (!allowed) throw createError({ status: 429, message: 'Too many links. Try again in an hour.' })
  return startTelegramLink(user.id)
})
