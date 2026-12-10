import type { H3Event } from 'h3'
import { and, eq, gt, inArray, isNull, lt } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'
import { LINK_CODE_TTL_MS, hashLinkCode, newConfirmCode, newLinkCode } from './codes'

/**
 * Who can be paged, their preferences (`paging_preferences`, defaults by role when they haven't saved any) and their
 * personal channels (`user_channels`): linking Telegram with a one-time code, adding and confirming an ntfy topic.
 * Only the team is ever paged: admins, members and viewers, not suspended, not app accounts.
 */
type ChannelRow = typeof schema.userChannels.$inferSelect

export interface PagedPerson extends PagingPerson {
  name: string
}

const TEAM_ROLES = ['admin', 'member', 'viewer'] as const

export function prefsFromRow(
  row: typeof schema.pagingPreferences.$inferSelect | undefined | null,
  role: 'admin' | 'member' | 'viewer',
): PagingPrefs {
  if (!row) return defaultPagingPrefs(role)
  const { userId: _u, updatedAt: _t, ...prefs } = row
  return prefs
}

/** Everyone who can be paged, with their preferences. */
export async function pagingPeople(): Promise<PagedPerson[]> {
  const rows = await db
    .select({
      user: {
        id: schema.users.id,
        role: schema.users.role,
        name: schema.users.name,
        displayName: schema.users.displayName,
      },
      prefs: schema.pagingPreferences,
    })
    .from(schema.users)
    .leftJoin(schema.pagingPreferences, eq(schema.pagingPreferences.userId, schema.users.id))
    .where(
      and(
        eq(schema.users.isGuest, false),
        inArray(schema.users.role, [...TEAM_ROLES]),
        isNull(schema.users.botAppId),
        isNull(schema.users.suspendedAt),
      ),
    )
  return rows.map(({ user, prefs }) => {
    const role = user.role as 'admin' | 'member' | 'viewer'
    return { id: user.id, role, name: displayName(user), prefs: prefsFromRow(prefs, role) }
  })
}

/** The person's role if they can be paged and act on pages: admins and members. Viewers are paged one-way. */
export async function pageResponder(userId: string) {
  const row = await db.query.users.findFirst({
    where: eq(schema.users.id, userId),
    columns: { id: true, role: true, name: true, displayName: true, isGuest: true, suspendedAt: true, botAppId: true },
  })
  if (!row || row.isGuest || row.suspendedAt || row.botAppId || !isInternal(row)) return null
  return { id: row.id, name: displayName(row), role: row.role, canAct: row.role === 'admin' || row.role === 'member' }
}

// --- preferences -----------------------------------------------------------------------------------------------------

const hhmm = z.string().refine(isQuietTime, 'Use a time such as 22:00')
export const pagingPrefsBody = z
  .object({
    tickets: z.enum(PAGING_TICKET_LEVELS),
    ticketScope: z.enum(PAGING_TICKET_SCOPES),
    monitors: z.enum(PAGING_MONITOR_LEVELS),
    quietStart: hhmm.nullable(),
    quietEnd: hhmm.nullable(),
    timeZone: z.string().trim().max(64).nullable(),
    quietCritical: z.boolean(),
    onCall: z.boolean(),
    contentLevel: z.enum(PAGING_CONTENT_LEVELS),
    browserPush: z.enum(PAGING_PUSH_LEVELS),
    appPush: z.enum(PAGING_PUSH_LEVELS),
  })
  .partial()
  .refine((p) => p.timeZone === undefined || p.timeZone === null || validTimeZone(p.timeZone), {
    message: 'Unknown time zone',
    path: ['timeZone'],
  })

function validTimeZone(zone: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

export async function readPrefs(userId: string, role: 'admin' | 'member' | 'viewer') {
  const row = await db.query.pagingPreferences.findFirst({ where: eq(schema.pagingPreferences.userId, userId) })
  return { prefs: prefsFromRow(row, role), isDefault: !row }
}

export async function savePrefs(
  userId: string,
  role: 'admin' | 'member' | 'viewer',
  input: z.output<typeof pagingPrefsBody>,
) {
  const { prefs } = await readPrefs(userId, role)
  const next: PagingPrefs = {
    ...prefs,
    ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)),
  }
  // Quiet hours need both ends.
  if (!next.quietStart || !next.quietEnd) {
    next.quietStart = null
    next.quietEnd = null
  }
  const values = { ...next, updatedAt: new Date() }
  await db
    .insert(schema.pagingPreferences)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: schema.pagingPreferences.userId, set: values })
  return next
}

// --- channels --------------------------------------------------------------------------------------------------------

export interface UserChannelDTO {
  id: number
  provider: 'telegram' | 'ntfy'
  displayName: string
  severities: PagingChannelLevel
  enabled: boolean
  state: 'pending' | 'connected' | 'disconnected'
  lastSentAt: Date | null
  lastError: string | null
}

export function toUserChannelDTO(r: ChannelRow): UserChannelDTO {
  return {
    id: r.id,
    provider: r.provider,
    displayName: r.displayName,
    severities: r.severities,
    enabled: r.enabled,
    state: r.state,
    lastSentAt: r.lastSentAt,
    lastError: r.lastError,
  }
}

export async function channelsOf(userId: string) {
  return db.select().from(schema.userChannels).where(eq(schema.userChannels.userId, userId))
}

export async function ownChannel(userId: string, id: number) {
  const row = await db.query.userChannels.findFirst({
    where: and(eq(schema.userChannels.id, id), eq(schema.userChannels.userId, userId)),
  })
  if (!row) throw createError({ status: 404, message: 'Channel not found' })
  return row
}

/** Tells the person's open tabs that their channels changed (a Telegram link completed, a channel was disconnected). */
export function publishChannelsChanged(event: H3Event, userId: string) {
  publish(event, channels.user(userId), { type: 'paging.channels', body: { userId } })
}

/** A one-time Telegram link: `https://t.me/<bot>?start=<code>`, valid 10 minutes, bound to this person. */
export async function startTelegramLink(userId: string) {
  const bot = await telegramConfig()
  if (!bot) throw createError({ status: 409, message: 'An admin hasn’t set up the Telegram bot yet' })
  const code = newLinkCode()
  const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS)
  // One live code per person and provider.
  await db
    .delete(schema.channelLinkCodes)
    .where(and(eq(schema.channelLinkCodes.userId, userId), eq(schema.channelLinkCodes.provider, 'telegram')))
  await db
    .insert(schema.channelLinkCodes)
    .values({ codeHash: await hashLinkCode(code), userId, provider: 'telegram', expiresAt })
  return { link: `https://t.me/${bot.username}?start=${code}`, bot: bot.username, expiresAt }
}

/** Uses a link code once: the person it belongs to, or null when it's unknown, used or expired. */
export async function redeemLinkCode(code: string, provider: 'telegram' | 'ntfy', channelId?: number) {
  const now = new Date()
  const [row] = await db
    .update(schema.channelLinkCodes)
    .set({ usedAt: now })
    .where(
      and(
        eq(schema.channelLinkCodes.codeHash, await hashLinkCode(code)),
        eq(schema.channelLinkCodes.provider, provider),
        isNull(schema.channelLinkCodes.usedAt),
        gt(schema.channelLinkCodes.expiresAt, now),
        channelId === undefined ? undefined : eq(schema.channelLinkCodes.channelId, channelId),
      ),
    )
    .returning()
  return row ?? null
}

const ntfyConfig = z.object({ url: z.string(), token: z.string().nullable() })
export type NtfyConfig = z.output<typeof ntfyConfig>

export async function readNtfyConfig(row: ChannelRow): Promise<NtfyConfig | null> {
  const parsed = ntfyConfig.safeParse(JSON.parse((await decryptSecret(row.config)) ?? 'null'))
  return parsed.success ? parsed.data : null
}

export const ntfyBody = z.object({
  url: z
    .string()
    .trim()
    .url()
    .max(500)
    .refine(
      (u) => /^https?:\/\/[^/]+\/[A-Za-z0-9_-]{1,64}$/.test(u),
      'Use a topic address such as https://ntfy.sh/your-topic',
    ),
  token: z.string().trim().max(500).nullable().default(null),
  severities: z.enum(PAGING_CHANNEL_LEVELS).default('urgent'),
})

/** Adds an ntfy topic, waiting for the six-digit code Ticketer sends to it. */
export async function addNtfyChannel(event: H3Event, userId: string, input: z.output<typeof ntfyBody>) {
  const { personal } = await readPagingSettings()
  const url = new URL(input.url)
  if (personal.ntfyServer && url.origin !== new URL(personal.ntfyServer).origin) {
    throw createError({ status: 400, message: `Use a topic on ${new URL(personal.ntfyServer).host}` })
  }
  const problem = await webhookUrlProblem(input.url)
  if (problem) throw createError({ status: 400, message: problem })
  const existing = await channelsOf(userId)
  if (existing.length >= 10) throw createError({ status: 400, message: 'You have 10 channels already' })
  const [row] = await db
    .insert(schema.userChannels)
    .values({
      userId,
      provider: 'ntfy',
      displayName: `${url.host}${url.pathname}`,
      config: await encryptSecret(JSON.stringify({ url: input.url, token: input.token || null })),
      severities: input.severities,
      state: 'pending',
    })
    .returning()
  await sendNtfyConfirmation(event, row!)
  return row!
}

/** Sends a fresh confirmation code to a pending ntfy topic. */
export async function sendNtfyConfirmation(event: H3Event, row: ChannelRow) {
  const code = newConfirmCode()
  await db
    .delete(schema.channelLinkCodes)
    .where(
      and(
        eq(schema.channelLinkCodes.userId, row.userId),
        eq(schema.channelLinkCodes.provider, 'ntfy'),
        eq(schema.channelLinkCodes.channelId, row.id),
      ),
    )
  await db
    .insert(schema.channelLinkCodes)
    .values({
      codeHash: await hashLinkCode(code),
      userId: row.userId,
      provider: 'ntfy',
      channelId: row.id,
      expiresAt: new Date(Date.now() + LINK_CODE_TTL_MS),
    })
  const config = await readNtfyConfig(row)
  if (!config) throw createError({ status: 400, message: 'The topic’s settings can’t be read' })
  try {
    await postNtfy(config, {
      title: 'Ticketer',
      message: `Your code to connect this topic to Ticketer: ${code}`,
      priority: 3,
      tags: ['key'],
    })
  } catch (error) {
    throw createError({
      status: 502,
      message: `Couldn’t send the code to the topic: ${error instanceof Error ? error.message : String(error)}`,
    })
  }
}

export async function confirmNtfyChannel(userId: string, id: number, code: string) {
  const row = await ownChannel(userId, id)
  if (row.provider !== 'ntfy') throw createError({ status: 400, message: 'Only ntfy topics are confirmed with a code' })
  const used = await redeemLinkCode(code, 'ntfy', id)
  if (!used || used.userId !== userId)
    throw createError({ status: 400, message: 'That code is wrong or expired. Send a new one.' })
  const [updated] = await db
    .update(schema.userChannels)
    .set({ state: 'connected', lastError: null })
    .where(eq(schema.userChannels.id, id))
    .returning()
  return updated!
}

/** Housekeeping (hourly): spent and expired codes, handled inbound updates older than a day. */
export async function prunePagingCodes() {
  const now = Date.now()
  await db.delete(schema.channelLinkCodes).where(lt(schema.channelLinkCodes.expiresAt, new Date(now - 60 * 60_000)))
  await db.delete(schema.inboundDeliveries).where(lt(schema.inboundDeliveries.receivedAt, new Date(now - 86_400_000)))
}

/** Admins: who linked what, with the provider's display name, never chat ids. */
export async function linkedAccounts() {
  const rows = await db
    .select({
      channel: schema.userChannels,
      user: { id: schema.users.id, name: schema.users.name, displayName: schema.users.displayName },
    })
    .from(schema.userChannels)
    .innerJoin(schema.users, eq(schema.users.id, schema.userChannels.userId))
  return rows.map(({ channel, user }) => ({
    ...toUserChannelDTO(channel),
    user: { id: user.id, name: displayName(user) },
  }))
}
