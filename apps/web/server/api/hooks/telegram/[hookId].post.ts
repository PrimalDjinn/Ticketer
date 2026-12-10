import { z } from 'zod'

const log = useLogger('telegram')
const params = z.object({ hookId: z.string().min(10).max(100) })

/**
 * Telegram updates for the paging bot (utils/pages/telegram.ts): linking (`/start <code>`), `/stop`, a blocked bot,
 * and button presses. The random path segment and the `X-Telegram-Bot-Api-Secret-Token` header are both checked; each
 * `update_id` is handled once.
 */
export default defineEventHandler(async (event) => {
  const { hookId } = await getValidatedRouterParams(event, params.parse)
  const config = await verifyTelegramRequest(event, hookId)
  const update = await readValidatedBody(event, telegramUpdate.parse)
  if (!(await firstDelivery(update.update_id))) return { ok: true }
  setEventActor(event, { type: 'app', id: 'telegram', name: 'Telegram' })
  try {
    const result = await handleTelegramUpdate(event, config.token, update)
    log.info('update', { id: update.update_id, result })
    return { ok: true }
  } catch (error) {
    await forgetDelivery(update.update_id).catch(() => {})
    log.error('update failed', { id: update.update_id, error: error instanceof Error ? error.message : String(error) })
    throw createError({ status: 500, message: 'Could not handle this update' })
  }
})
