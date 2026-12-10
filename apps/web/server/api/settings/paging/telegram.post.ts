import { z } from 'zod'

const body = z.object({ botToken: z.string().trim().max(200).nullable().default(null) })

/**
 * Connects the instance's Telegram bot for personal pages: checks the token, registers the webhook with a fresh secret,
 * and stores the token encrypted. Without a token, uses NUXT_TELEGRAM_BOT_TOKEN.
 */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { botToken } = await readValidatedBody(event, body.parse)
  const { username } = await connectTelegram(event, botToken)
  await audit(
    event,
    'settings.paging.telegram_connected',
    { type: 'settings', id: 'paging', name: 'Paging' },
    { username },
  )
  return telegramStatus()
})
