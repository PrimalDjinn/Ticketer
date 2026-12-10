import type { H3Event } from 'h3'
import { and, eq, ne } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'
import { newWebhookToken, readPageButtonData, telegramRequestOk, telegramStartCode, type PageAction } from './codes'

/**
 * The instance's Telegram bot for personal pages (rfcs/0004-urgent-paging.md). An admin gives a bot token from
 * @BotFather; Ticketer registers a webhook at `/api/hooks/telegram/<random id>` with a random `secret_token`, so every
 * update is checked twice. Webhooks only (nothing polls), so it works on Workers. People link their account through
 * `https://t.me/<bot>?start=<code>`; pages arrive as messages from the bot with **Acknowledge**, **Resolve** and **Not
 * urgent** buttons. The token and the secret are stored encrypted; NUXT_TELEGRAM_BOT_TOKEN wins over the stored token.
 */
const log = useLogger('telegram')
const TIMEOUT_MS = 10_000

const stored = z.object({
  /** Encrypted; null when the token comes from NUXT_TELEGRAM_BOT_TOKEN. */
  botToken: z.string().nullable(),
  botId: z.number(),
  username: z.string(),
  hookId: z.string(),
  /** Encrypted. */
  secret: z.string(),
  webhookUrl: z.string(),
  connectedAt: z.number(),
})

export function telegramApiBase() {
  return (useRuntimeConfig().telegram.apiUrl || 'https://api.telegram.org').replace(/\/+$/, '')
}

function envToken() {
  return useRuntimeConfig().telegram.botToken.trim() || null
}

/** The bot, when one is set up and its secrets can be read. */
export async function telegramConfig() {
  const s = await getSetting('paging_telegram', stored)
  if (!s) return null
  const token = envToken() ?? (await decryptSecret(s.botToken))
  const secret = await decryptSecret(s.secret)
  if (!token || !secret) return null
  return { token, secret, hookId: s.hookId, username: s.username, botId: s.botId }
}

/** For Monitoring > Paging: whether it's set up, the bot's name and where its webhook points. Never the token. */
export async function telegramStatus() {
  const s = await getSetting('paging_telegram', stored)
  const config = s ? await telegramConfig() : null
  return {
    connected: !!config,
    username: s?.username ?? null,
    webhookHost: s ? new URL(s.webhookUrl).host : null,
    connectedAt: s?.connectedAt ?? null,
    tokenFromEnv: !!envToken(),
    problem:
      s && !config ? 'The stored token can’t be read (was NUXT_APP_SECRET changed?). Connect the bot again.' : null,
  }
}

type TelegramAnswer = {
  ok: boolean
  result?: unknown
  error_code?: number
  description?: string
  parameters?: { retry_after?: number }
}

export class TelegramError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The chat is gone for good: blocked bot, deleted account, unknown chat. */
    readonly gone: boolean,
    readonly retryAfter: number | null,
  ) {
    super(message)
  }
}

/** One Bot API call. Throws `TelegramError` with what Telegram said. */
export async function telegramCall<T = unknown>(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(`${telegramApiBase()}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    // Workers don't support redirect: 'error'; a redirect is refused below like any other answer.
    redirect: 'manual',
  })
  const answer = (await response
    .json()
    .catch(() => ({ ok: false, description: `Answered ${response.status}` }))) as TelegramAnswer
  if (answer.ok) return answer.result as T
  const status = answer.error_code ?? response.status
  const description = (answer.description ?? `Answered ${status}`).slice(0, 200)
  const gone =
    status === 403 || (status === 400 && /chat not found|user is deactivated|bot was blocked/i.test(description))
  throw new TelegramError(description, status, gone, answer.parameters?.retry_after ?? null)
}

/**
 * Connects a bot: checks the token (`getMe`), registers the webhook with a fresh path and secret, and stores it.
 * Connecting a different bot drops everyone's Telegram links, since people have to start the new bot themselves.
 */
export async function connectTelegram(event: H3Event, tokenInput: string | null) {
  const token = tokenInput?.trim() || envToken()
  if (!token) throw createError({ status: 400, message: 'Give the bot token from @BotFather' })
  let me: { id: number; username?: string; is_bot?: boolean }
  try {
    me = await telegramCall(token, 'getMe', {})
  } catch (error) {
    throw createError({
      status: 400,
      message: `Telegram refused the token: ${error instanceof Error ? error.message : String(error)}`,
    })
  }
  if (!me.username) throw createError({ status: 400, message: 'That token isn’t a bot’s' })
  const hookId = newWebhookToken(18)
  const secret = newWebhookToken(32)
  const webhookUrl = publicUrl(event, `/api/hooks/telegram/${hookId}`)
  try {
    await telegramCall(token, 'setWebhook', {
      url: webhookUrl,
      secret_token: secret,
      allowed_updates: ['message', 'callback_query', 'my_chat_member'],
      // One at a time, so a person's messages arrive in order.
      max_connections: 1,
      drop_pending_updates: true,
    })
  } catch (error) {
    throw createError({
      status: 400,
      message: `Telegram couldn’t register ${webhookUrl}: ${error instanceof Error ? error.message : String(error)}. Telegram needs a public https:// address (set NUXT_SITE_URL).`,
    })
  }
  const before = await getSetting('paging_telegram', stored)
  if (before && before.botId !== me.id) {
    await db.delete(schema.userChannels).where(eq(schema.userChannels.provider, 'telegram'))
  }
  await setSetting('paging_telegram', {
    botToken: tokenInput?.trim() ? await encryptSecret(token) : null,
    botId: me.id,
    username: me.username,
    hookId,
    secret: await encryptSecret(secret),
    webhookUrl,
    connectedAt: Date.now(),
  } satisfies z.input<typeof stored>)
  await telegramCall(token, 'setMyCommands', {
    commands: [
      { command: 'start', description: 'Connect this chat to Ticketer' },
      { command: 'stop', description: 'Stop pages here' },
    ],
  }).catch(() => {})
  return { username: me.username }
}

/** Removes the bot: its webhook goes, and so does everyone's Telegram link. */
export async function disconnectTelegram() {
  const config = await telegramConfig()
  const s = await getSetting('paging_telegram', stored)
  if (config)
    await telegramCall(config.token, 'deleteWebhook', {}).catch((error) =>
      log.warn('deleteWebhook failed', error instanceof Error ? error.message : String(error)),
    )
  await deleteSetting('paging_telegram')
  await db.delete(schema.userChannels).where(eq(schema.userChannels.provider, 'telegram'))
  return { username: s?.username ?? null }
}

// --- sending ---------------------------------------------------------------------------------------------------------

export interface TelegramButton {
  text: string
  /** `callback_data` (an action) or a link. */
  data?: string
  url?: string
}

/** Sends a message to a chat; returns `chat_id:message_id`. */
export async function sendTelegramMessage(chatId: string, text: string, buttons: TelegramButton[][] = []) {
  const config = await telegramConfig()
  if (!config) throw new TelegramError('The Telegram bot isn’t set up', 0, false, null)
  const result = await telegramCall<{ message_id: number }>(config.token, 'sendMessage', {
    chat_id: chatId,
    text: text.slice(0, 4000),
    disable_web_page_preview: true,
    ...(buttons.length
      ? {
          reply_markup: {
            inline_keyboard: buttons.map((row) =>
              row.map((b) => (b.url ? { text: b.text, url: b.url } : { text: b.text, callback_data: b.data })),
            ),
          },
        }
      : {}),
  })
  return `${chatId}:${result.message_id}`
}

/** Telegram only takes public https addresses in link buttons; elsewhere the link stays in the text. */
export function telegramLinkButtonOk(url: string) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !/^(localhost|127\.|\[::1\])/.test(u.hostname) && u.hostname.includes('.')
  } catch {
    return false
  }
}

// --- the webhook -----------------------------------------------------------------------------------------------------

const from = z.object({
  id: z.number().int(),
  is_bot: z.boolean().optional(),
  username: z.string().max(64).optional(),
  first_name: z.string().max(200).optional(),
})
const chat = z.object({ id: z.number().int(), type: z.string().max(20) })
export const telegramUpdate = z.object({
  update_id: z.number().int(),
  message: z
    .object({ message_id: z.number().int(), from: from.optional(), chat, text: z.string().max(4096).optional() })
    .optional(),
  callback_query: z
    .object({
      id: z.string().max(100),
      from,
      data: z.string().max(64).optional(),
      message: z.object({ message_id: z.number().int(), chat }).optional(),
    })
    .optional(),
  my_chat_member: z.object({ chat, from, new_chat_member: z.object({ status: z.string().max(20) }) }).optional(),
})
export type TelegramUpdate = z.output<typeof telegramUpdate>

/** Checks the hook id and secret header; throws 404 (unknown hook) or 401. */
export async function verifyTelegramRequest(event: H3Event, hookId: string) {
  const config = await telegramConfig()
  const ok = telegramRequestOk(config ? { hookId: config.hookId, secret: config.secret } : null, {
    hookId,
    secret: getHeader(event, 'x-telegram-bot-api-secret-token'),
  })
  if (!ok) throw createError({ status: config && config.hookId === hookId ? 401 : 404, message: 'Not found' })
  return config!
}

/** Records the update once; false when it was handled already (Telegram redelivers until it gets a 200). */
export async function firstDelivery(updateId: number) {
  const [row] = await db
    .insert(schema.inboundDeliveries)
    .values({ provider: 'telegram', id: String(updateId), receivedAt: new Date() })
    .onConflictDoNothing()
    .returning()
  return !!row
}

export async function forgetDelivery(updateId: number) {
  await db
    .delete(schema.inboundDeliveries)
    .where(and(eq(schema.inboundDeliveries.provider, 'telegram'), eq(schema.inboundDeliveries.id, String(updateId))))
}

const ACTION_LABEL: Record<PageAction, string> = {
  ack: 'Acknowledged',
  resolve: 'Resolved',
  'not-urgent': 'Marked not urgent',
}

/** Handles one verified update: linking, /stop, a blocked bot, and button presses. Returns what it did, for the log. */
export async function handleTelegramUpdate(event: H3Event, token: string, update: TelegramUpdate): Promise<string> {
  const reply = (chatId: number, text: string) =>
    telegramCall(token, 'sendMessage', { chat_id: chatId, text, disable_web_page_preview: true }).catch(() => {})

  if (update.my_chat_member) {
    const status = update.my_chat_member.new_chat_member.status
    if (update.my_chat_member.chat.type === 'private' && (status === 'kicked' || status === 'left')) {
      await markTelegramGone(event, String(update.my_chat_member.from.id), 'You blocked the bot in Telegram')
      return 'blocked'
    }
    return 'ignored: member update'
  }

  if (update.callback_query) {
    const q = update.callback_query
    const answer = (text: string) =>
      telegramCall(token, 'answerCallbackQuery', { callback_query_id: q.id, text: text.slice(0, 200) }).catch(() => {})
    const { allowed } = await hitRateLimit(`telegram:${q.from.id}`, 30, 60_000)
    if (!allowed) {
      await answer('Too many presses. Try again in a minute.')
      return 'rate limited'
    }
    const button = readPageButtonData(q.data)
    if (!button) {
      await answer('This button no longer works.')
      return 'ignored: unknown button'
    }
    const link = await db.query.userChannels.findFirst({
      where: and(
        eq(schema.userChannels.provider, 'telegram'),
        eq(schema.userChannels.externalUserId, String(q.from.id)),
      ),
    })
    const person = link ? await pageResponder(link.userId) : null
    if (!link || !person) {
      await answer('This Telegram account isn’t connected to Ticketer.')
      return 'refused: not linked'
    }
    if (!person.canAct) {
      await answer('Viewers can’t acknowledge or resolve pages.')
      return 'refused: viewer'
    }
    const result = await actOnPage(
      event,
      button.pageId,
      button.action,
      { id: person.id, name: person.name },
      'telegram',
    )
    await answer(result.message)
    if (result.ok && q.message) {
      // Take the buttons off the message that was pressed.
      await telegramCall(token, 'editMessageReplyMarkup', {
        chat_id: q.message.chat.id,
        message_id: q.message.message_id,
        reply_markup: { inline_keyboard: [] },
      }).catch(() => {})
    }
    return `${button.action}: ${result.ok ? 'done' : result.message}`
  }

  const message = update.message
  if (!message?.from || message.chat.type !== 'private' || message.from.is_bot) return 'ignored: not a private message'
  const text = message.text?.trim() ?? ''
  const { allowed } = await hitRateLimit(`telegram:${message.from.id}`, 30, 60_000)
  if (!allowed) return 'rate limited'

  if (text.startsWith('/start')) {
    const code = telegramStartCode(text)
    if (!code) {
      await reply(
        message.chat.id,
        'To get pages here, open Ticketer, go to Account > Paging and select Connect Telegram.',
      )
      return 'start without a code'
    }
    const used = await redeemLinkCode(code, 'telegram')
    const person = used ? await pageResponder(used.userId) : null
    if (!used || !person) {
      await reply(
        message.chat.id,
        'This link has expired or was used already. Open Ticketer, go to Account > Paging and select Connect Telegram again.',
      )
      return 'start with a bad code'
    }
    const externalUserId = String(message.from.id)
    const name = message.from.username ? `@${message.from.username}` : (message.from.first_name ?? 'Telegram')
    // One Telegram account per person, and per account one person: the code proves both sides.
    const previous = await db.query.userChannels.findFirst({
      where: and(eq(schema.userChannels.provider, 'telegram'), eq(schema.userChannels.externalUserId, externalUserId)),
    })
    if (previous && previous.userId !== person.id) {
      await notify(
        event,
        previous.userId,
        {
          type: 'paging',
          message: `Your Telegram account ${previous.displayName} was connected to someone else’s Ticketer account, so it no longer gets your pages.`,
          link: '/account#paging',
        },
        { push: false },
      )
      publishChannelsChanged(event, previous.userId)
    }
    await db
      .delete(schema.userChannels)
      .where(and(eq(schema.userChannels.provider, 'telegram'), eq(schema.userChannels.externalUserId, externalUserId)))
    const mine = await db.query.userChannels.findFirst({
      where: and(eq(schema.userChannels.provider, 'telegram'), eq(schema.userChannels.userId, person.id)),
    })
    if (mine) {
      await db
        .update(schema.userChannels)
        .set({
          externalUserId,
          externalChatId: String(message.chat.id),
          displayName: name,
          state: 'connected',
          enabled: true,
          lastError: null,
        })
        .where(eq(schema.userChannels.id, mine.id))
    } else {
      await db
        .insert(schema.userChannels)
        .values({
          userId: person.id,
          provider: 'telegram',
          externalUserId,
          externalChatId: String(message.chat.id),
          displayName: name,
        })
    }
    await reply(
      message.chat.id,
      `Connected to Ticketer as ${person.name}. Pages for you arrive here, with buttons to acknowledge them. Send /stop to stop them. Replies to customers from Telegram aren’t available yet; answer in Ticketer.`,
    )
    publishChannelsChanged(event, person.id)
    log.info('telegram linked', { user: person.id })
    return 'linked'
  }

  if (text === '/stop' || text.startsWith('/stop@')) {
    const removed = await db
      .delete(schema.userChannels)
      .where(
        and(
          eq(schema.userChannels.provider, 'telegram'),
          eq(schema.userChannels.externalUserId, String(message.from.id)),
        ),
      )
      .returning()
    for (const r of removed) publishChannelsChanged(event, r.userId)
    await reply(
      message.chat.id,
      removed.length ? 'Disconnected. You won’t get pages here any more.' : 'This chat isn’t connected to Ticketer.',
    )
    return 'stopped'
  }

  await reply(
    message.chat.id,
    'Ticketer sends pages here. Replies from Telegram aren’t available yet: answer in Ticketer.',
  )
  return 'ignored: plain message'
}

/** Telegram said the chat is gone (403): the link is disconnected and its owner told in the app. */
export async function markTelegramGone(event: H3Event, externalUserId: string, why: string) {
  const rows = await db
    .update(schema.userChannels)
    .set({ state: 'disconnected', lastError: why })
    .where(
      and(
        eq(schema.userChannels.provider, 'telegram'),
        eq(schema.userChannels.externalUserId, externalUserId),
        ne(schema.userChannels.state, 'disconnected'),
      ),
    )
    .returning()
  for (const r of rows) {
    await notify(
      event,
      r.userId,
      {
        type: 'paging',
        message: `Telegram stopped taking your pages (${why}). Connect it again under Account > Paging.`,
        link: '/account#paging',
      },
      { push: false },
    )
    publishChannelsChanged(event, r.userId)
  }
}

export { ACTION_LABEL as TELEGRAM_ACTION_LABEL }
