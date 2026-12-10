/** Removes the Telegram bot: its webhook and everyone's Telegram links go. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { username } = await disconnectTelegram()
  await audit(
    event,
    'settings.paging.telegram_removed',
    { type: 'settings', id: 'paging', name: 'Paging' },
    { username },
  )
  return telegramStatus()
})
