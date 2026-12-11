import type { H3Event } from 'h3'
import { and, asc, eq, isNotNull, lte, max, sql } from 'drizzle-orm'
import { ulid } from 'ulid'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * Alert channels (rfcs/0003-uptime-monitoring.md, rfcs/0004-urgent-paging.md). Each is one HTTP request with the
 * admin's own credentials; Apprise (a self-hosted notifier) reaches 100+ more services without code here. Config is
 * stored encrypted because it holds keys and tokens.
 *
 * Every alert goes through `alert_deliveries`: queued, sent at once, and retried by the every-minute job (1, 2, 4 and 8
 * minutes later, 5 tries in all) until the channel takes it. Monitors queue their alerts here; urgent tickets too
 * (utils/ticket-paging.ts). Messages come from one model in shared/utils/paging.ts.
 */
const log = useLogger('alerts')
const TIMEOUT_MS = 10_000
/** A row being sent now isn't picked up by the job for this long. */
const LEASE_MS = 2 * 60_000
/** Deliveries one job run may send: well under Workers' subrequest limit. */
const MAX_PER_RUN = 50
const HOUR = 3_600_000

type ChannelRow = typeof schema.alertChannels.$inferSelect
type DeliveryRow = typeof schema.alertDeliveries.$inferSelect

const httpsUrl = z.string().trim().url().max(2000).refine((u) => /^https?:\/\//i.test(u), 'Use an http:// or https:// address')
const header = z.record(z.string().regex(/^[A-Za-z0-9-]{1,100}$/), z.string().max(2000))

export const channelConfig = z.discriminatedUnion('type', [
  z.object({ type: z.literal('email'), to: z.array(z.string().trim().email().max(320)).min(1).max(20) }),
  z.object({ type: z.literal('slack'), url: httpsUrl }),
  z.object({ type: z.literal('mattermost'), url: httpsUrl, channel: z.string().max(100).optional() }),
  z.object({ type: z.literal('discord'), url: httpsUrl }),
  z.object({ type: z.literal('teams'), url: httpsUrl }),
  z.object({ type: z.literal('telegram'), botToken: z.string().trim().min(10).max(200), chatId: z.string().trim().min(1).max(100) }),
  z.object({ type: z.literal('ntfy'), url: httpsUrl, token: z.string().max(500).optional(), priority: z.enum(['min', 'low', 'default', 'high', 'urgent']).default('high') }),
  /** WhatsApp Cloud API (Meta). Without a template, plain text (only within 24 h of the recipient's last message). */
  z.object({
    type: z.literal('whatsapp'),
    phoneNumberId: z.string().trim().regex(/^\d{5,30}$/),
    accessToken: z.string().trim().min(10).max(1000),
    to: z.array(z.string().trim().regex(/^\+?\d{6,20}$/)).min(1).max(10),
    template: z.string().trim().max(100).optional(),
    language: z.string().trim().max(20).default('en'),
  }),
  z.object({
    type: z.literal('twilio'),
    accountSid: z.string().trim().regex(/^AC[0-9a-f]{32}$/i),
    authToken: z.string().trim().min(10).max(200),
    from: z.string().trim().min(5).max(40),
    to: z.array(z.string().trim().min(5).max(40)).min(1).max(10),
  }),
  /** Apprise API server (https://github.com/caronc/apprise-api): `urls` are Apprise URLs, or a `key` stored there. */
  z.object({ type: z.literal('apprise'), url: httpsUrl, urls: z.string().max(4000).optional(), key: z.string().max(100).optional(), token: z.string().max(500).optional() }),
  /** A Standard Webhooks–signed JSON POST, like Tenzi's own webhooks. */
  z.object({ type: z.literal('webhook'), url: httpsUrl, secret: z.string().optional() }),
  /** Any request: method, headers and a body template with {{placeholders}}. */
  z.object({
    type: z.literal('http'),
    url: httpsUrl,
    method: z.enum(['POST', 'PUT', 'PATCH', 'GET']).default('POST'),
    headers: header.default({}),
    body: z.string().max(10_000).default(''),
  }),
])
export type ChannelConfig = z.output<typeof channelConfig>

export const channelBody = z.object({
  name: z.string().trim().min(1).max(80),
  enabled: z.boolean().default(true),
  /** Which urgent tickets it also gets. */
  tickets: z.enum(CHANNEL_TICKET_RULES).default('off'),
  contentLevel: z.enum(CHANNEL_CONTENT_LEVELS).default('minimal'),
  config: channelConfig,
})

async function send(event: H3Event, c: ChannelConfig, a: Alert) {
  const m = alertMessage(a)
  const { text, details } = m
  const post = async (url: string, init: RequestInit, checkUrl = true) => {
    if (checkUrl) {
      const problem = await webhookUrlProblem(url)
      if (problem) throw new Error(problem)
    }
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), ...init })
    // Never the answer verbatim: it can echo the request (recipients, numbers, tokens).
    if (!response.ok) throw new Error(httpErrorText(response.status, response.statusText, (await response.text().catch(() => '')).slice(0, 500)))
  }
  const json = (body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  switch (c.type) {
    case 'email': {
      for (const to of c.to) await sendMail(event, { to, subject: text, text: `${text}\n\n${details}`, html: `<p>${escapeHtml(text)}</p><p>${escapeHtml(details).replaceAll('\n', '<br>')}</p>` }, { throwErrors: true })
      return
    }
    case 'slack':
      return post(c.url, json({ text: `${text}\n${details}` }))
    case 'mattermost':
      return post(c.url, json({ text: `${text}\n${details}`, ...(c.channel ? { channel: c.channel } : {}) }))
    case 'discord':
      return post(c.url, json({ content: `${text}\n${details}`.slice(0, 2000) }))
    case 'teams':
      return post(c.url, json({ text: `${text}\n\n${details}` }))
    case 'telegram':
      return post(`https://api.telegram.org/bot${c.botToken}/sendMessage`, json({ chat_id: c.chatId, text: `${text}\n${details}`, disable_web_page_preview: true }), false)
    case 'ntfy': {
      // The body is the message without the link, which ntfy opens on a tap (`click`).
      const body = a.kind === 'ticket' || a.kind === 'summary' ? `${text}\n${details.replace(a.link, '')}` : `${text}\n${a.error && a.kind !== 'up' ? `Error: ${a.error}` : ''}`
      return post(c.url, {
        method: 'POST',
        headers: {
          title: m.title,
          priority: m.tone === 'ok' || m.tone === 'info' ? 'default' : c.priority,
          tags: m.tone === 'ok' ? 'green_circle' : m.tone === 'warning' ? 'warning' : a.kind === 'ticket' || a.kind === 'summary' ? 'rotating_light' : 'red_circle',
          click: a.link,
          ...(c.token ? { authorization: `Bearer ${c.token}` } : {}),
        },
        body: body.trim(),
      })
    }
    case 'whatsapp':
      for (const to of c.to) {
        const body = c.template
          ? { messaging_product: 'whatsapp', to: to.replace(/^\+/, ''), type: 'template', template: { name: c.template, language: { code: c.language }, components: [{ type: 'body', parameters: [{ type: 'text', text: m.subject }, { type: 'text', text: text }] }] } }
          : { messaging_product: 'whatsapp', to: to.replace(/^\+/, ''), type: 'text', text: { body: `${text}\n${details}` } }
        await post(`https://graph.facebook.com/v21.0/${c.phoneNumberId}/messages`, { ...json(body), headers: { 'content-type': 'application/json', authorization: `Bearer ${c.accessToken}` } }, false)
      }
      return
    case 'twilio':
      for (const to of c.to) {
        await post(
          `https://api.twilio.com/2010-04-01/Accounts/${c.accountSid}/Messages.json`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${btoa(`${c.accountSid}:${c.authToken}`)}` },
            body: new URLSearchParams({ From: c.from, To: to, Body: `${text}\n${details}` }).toString(),
          },
          false,
        )
      }
      return
    case 'apprise':
      return post(`${c.url.replace(/\/+$/, '')}/notify${c.key ? `/${encodeURIComponent(c.key)}` : ''}`, {
        ...json({ ...(c.urls ? { urls: c.urls } : {}), title: m.title, body: `${text}\n${details}`, type: m.tone === 'ok' ? 'success' : m.tone === 'warning' ? 'warning' : m.tone === 'info' ? 'info' : 'failure' }),
        headers: { 'content-type': 'application/json', ...(c.token ? { authorization: `Bearer ${c.token}` } : {}) },
      })
    case 'webhook': {
      const id = `alert_${ulid().toLowerCase()}`
      const timestamp = Math.floor(Date.now() / 1000)
      const body = JSON.stringify({ type: m.webhookType, timestamp: new Date().toISOString(), data: a })
      return post(c.url, { method: 'POST', headers: { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': String(timestamp), 'webhook-signature': await signWebhook(c.secret!, id, timestamp, body) }, body })
    }
    case 'http': {
      const isJson = Object.entries(c.headers).some(([k, v]) => k.toLowerCase() === 'content-type' && v.includes('json'))
      const headers = Object.fromEntries(Object.entries(c.headers).map(([k, v]) => [k, fillAlertTemplate(v, m.values, 'text')]))
      return post(fillAlertTemplate(c.url, m.values, 'url'), {
        method: c.method,
        headers,
        ...(c.method === 'GET' ? {} : { body: fillAlertTemplate(c.body, m.values, isJson ? 'json' : 'text') }),
      })
    }
  }
}

function escapeHtml(s: string) {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

async function loadConfig(row: typeof schema.alertChannels.$inferSelect): Promise<ChannelConfig | null> {
  const parsed = channelConfig.safeParse(JSON.parse((await decryptSecret(row.config)) ?? 'null'))
  return parsed.success ? parsed.data : null
}

// --- the queue -------------------------------------------------------------------------------------------------------

export interface AlertResult {
  /** The channel. */
  id: number
  name: string
  ok: boolean
  error: string | null
  /** Failed and won't be tried again. */
  gaveUp: boolean
}

export type NewDelivery = { channelId: number; kind: DeliveryRow['kind']; subject: string; alert: Alert; status?: 'pending' | 'held' | 'skipped'; maxAttempts?: number; note?: string }

/** Adds deliveries; pending ones are leased, so the job leaves them to whoever sends them now (`sendDeliveries`). */
export async function queueDeliveries(rows: NewDelivery[]): Promise<DeliveryRow[]> {
  if (!rows.length) return []
  const now = Date.now()
  const values = rows.map((r, i) => ({
    // Same millisecond, still in order.
    id: ulid(now + i),
    channelId: r.channelId,
    kind: r.kind,
    subject: r.subject,
    alert: r.alert as unknown as Record<string, unknown>,
    status: r.status ?? 'pending',
    maxAttempts: r.maxAttempts ?? ALERT_ATTEMPTS,
    nextAttemptAt: (r.status ?? 'pending') === 'pending' ? new Date(now + LEASE_MS) : null,
    lastError: r.note ?? null,
    createdAt: new Date(now),
  }))
  return inChunks(values, rowsPerInsert(schema.alertDeliveries), (part) => db.insert(schema.alertDeliveries).values(part).returning())
}

/** A newer alert about the same thing replaces those still waiting for a retry. */
export async function supersedeDeliveries(subject: string) {
  await db
    .update(schema.alertDeliveries)
    .set({ status: 'skipped', nextAttemptAt: null, lastError: 'Replaced by a newer alert' })
    .where(and(eq(schema.alertDeliveries.subject, subject), eq(schema.alertDeliveries.status, 'pending')))
}

/** One try at one delivery: records the outcome on the delivery and the channel. Never throws. */
async function attempt(event: H3Event, d: DeliveryRow, channel: ChannelRow): Promise<AlertResult> {
  const now = Date.now()
  const attempts = d.attempts + 1
  try {
    const config = await loadConfig(channel)
    if (!config) throw new Error('The channel’s settings can’t be read')
    await send(event, config, d.alert as unknown as Alert)
    await db.update(schema.alertDeliveries).set({ status: 'sent', attempts, nextAttemptAt: null, lastError: null, sentAt: new Date(now) }).where(eq(schema.alertDeliveries.id, d.id))
    await db.update(schema.alertChannels).set({ lastSentAt: new Date(now), lastError: null }).where(eq(schema.alertChannels.id, channel.id))
    return { id: channel.id, name: channel.name, ok: true, error: null, gaveUp: false }
  } catch (error) {
    const message = deliveryErrorText(error)
    const again = attempts < d.maxAttempts
    log.warn('alert failed', { channel: channel.id, type: channel.type, kind: d.kind, attempt: attempts, error: message })
    await db
      .update(schema.alertDeliveries)
      .set({ status: again ? 'pending' : 'failed', attempts, nextAttemptAt: again ? new Date(alertRetryAt(now, attempts)) : null, lastError: message })
      .where(eq(schema.alertDeliveries.id, d.id))
    await db.update(schema.alertChannels).set({ lastError: message }).where(eq(schema.alertChannels.id, channel.id))
    return { id: channel.id, name: channel.name, ok: false, error: message.slice(0, 200), gaveUp: !again }
  }
}

/** Sends deliveries now, in parallel, and returns how each did. Disabled and deleted channels are skipped. */
export async function sendDeliveries(event: H3Event, rows: DeliveryRow[]): Promise<AlertResult[]> {
  const pending = rows.filter((r) => r.status === 'pending')
  if (!pending.length) return []
  const channels = await db.select().from(schema.alertChannels).where(inList(schema.alertChannels.id, [...new Set(pending.map((r) => r.channelId))]))
  const byId = new Map(channels.map((c) => [c.id, c]))
  const results = await Promise.all(
    pending.map(async (d) => {
      const channel = byId.get(d.channelId)
      if (!channel?.enabled) {
        await skip(d.id, 'The channel is off')
        return null
      }
      return attempt(event, d, channel)
    }),
  )
  return results.filter((r): r is AlertResult => !!r)
}

async function skip(id: string, reason: string) {
  await db.update(schema.alertDeliveries).set({ status: 'skipped', nextAttemptAt: null, lastError: reason }).where(eq(schema.alertDeliveries.id, id))
}

/** Queues an alert for each enabled channel of `channelIds` and sends it now; the job retries the failures. */
export async function sendAlerts(event: H3Event, channelIds: number[], input: { kind: DeliveryRow['kind']; subject: string; alert: Alert; maxAttempts?: number }): Promise<AlertResult[]> {
  if (!channelIds.length) return []
  const channels = await db.select().from(schema.alertChannels).where(inList(schema.alertChannels.id, channelIds))
  const rows = await queueDeliveries(channels.filter((c) => c.enabled).map((c) => ({ channelId: c.id, kind: input.kind, subject: input.subject, alert: input.alert, maxAttempts: input.maxAttempts })))
  return sendDeliveries(event, rows)
}

/**
 * Tells admins a channel couldn't send a ticket page: once an hour per channel and kind of notice, so a flood of
 * tickets to a broken channel is one notification, not one per ticket.
 */
export async function noticeChannelFailures(event: H3Event, results: AlertResult[], what: string, gaveUp = false) {
  for (const r of results.filter((x) => !x.ok && x.gaveUp === gaveUp)) {
    const { allowed } = await hitRateLimit(`alert-notice:${gaveUp ? 'gave-up' : 'failed'}:${r.id}`, 1, HOUR)
    if (!allowed) continue
    await notify(event, await adminIds(), {
      type: 'monitor',
      message: gaveUp ? `Alert channel “${r.name}” couldn’t send ${what} after ${ALERT_ATTEMPTS} tries: ${r.error}` : `Alert channel “${r.name}” couldn’t send ${what}; Tenzi will retry. ${r.error}`,
      link: '/settings/alert-channels',
    })
  }
}

const RANK = { Default: 0, Urgent: 1, Emergency: 2 } as const

/** Why a retry is no longer wanted, or null. */
async function staleReason(d: DeliveryRow, channel: ChannelRow | undefined, cache: { monitors: Map<number, typeof schema.monitors.$inferSelect | null>; tickets: Map<number, { status: string; urgency: TicketUrgency } | null> }) {
  if (!channel?.enabled) return 'The channel is off'
  const [type, rawId] = d.subject.split(':')
  const id = Number(rawId)
  if (d.kind === 'monitor' && type === 'monitor') {
    if (!cache.monitors.has(id)) cache.monitors.set(id, (await db.query.monitors.findFirst({ where: eq(schema.monitors.id, id) })) ?? null)
    const m = cache.monitors.get(id)
    const alert = d.alert as unknown as MonitorAlert
    // Channels taken off the monitor since are dropped, and so is the alert once the monitor is paused or, for a down
    // alert, no longer down.
    if (!m || !m.enabled) return 'The monitor is paused or deleted'
    if (!m.channelIds.includes(d.channelId)) return 'The channel was taken off the monitor'
    if (alert.kind === 'down' && m.state !== 'down') return 'The monitor is no longer down'
  }
  if (d.kind === 'ticket' && type === 'ticket') {
    if (!cache.tickets.has(id)) cache.tickets.set(id, (await db.query.tickets.findFirst({ where: eq(schema.tickets.id, id), columns: { status: true, urgency: true } })) ?? null)
    const t = cache.tickets.get(id)
    const alert = d.alert as unknown as TicketAlert
    if (!t) return 'The ticket was deleted'
    if (t.status === 'Resolved' || t.status === 'Closed') return 'The ticket is resolved'
    if (RANK[t.urgency] < RANK[alert.urgency]) return 'The ticket’s urgency was lowered'
    if (!channelTakesTicket(channel.tickets, alert.urgency)) return 'The channel no longer takes these tickets'
  }
  return null
}

/** Retries from before the queue (`monitors.alert_retry`) move onto it, once, after an upgrade. */
async function adoptLegacyRetries() {
  const legacy = await db.select().from(schema.monitors).where(isNotNull(schema.monitors.alertRetry))
  for (const m of legacy) {
    const retry = m.alertRetry!
    const rows = await queueDeliveries(retry.channelIds.map((channelId) => ({ channelId, kind: 'monitor' as const, subject: `monitor:${m.id}`, alert: retry.alert })))
    if (rows.length) {
      await db
        .update(schema.alertDeliveries)
        .set({ attempts: retry.attempts, nextAttemptAt: new Date(retry.nextAt) })
        .where(inList(schema.alertDeliveries.id, rows.map((r) => r.id)))
    }
    await db.update(schema.monitors).set({ alertRetry: null }).where(eq(schema.monitors.id, m.id))
  }
}

/**
 * Ends pauses: a channel that held ticket pages over its limit gets one summary of how many arrived, once the pause
 * (`CHANNEL_WINDOW_MS` after the pause summary) is over.
 */
async function releaseHeldPages(event: H3Event) {
  const held = await db
    .select({ channelId: schema.alertDeliveries.channelId, count: sql<number>`count(*)`, last: max(schema.alertDeliveries.createdAt) })
    .from(schema.alertDeliveries)
    .where(eq(schema.alertDeliveries.status, 'held'))
    .groupBy(schema.alertDeliveries.channelId)
  if (!held.length) return
  const now = Date.now()
  const pauses = await db
    .select({ channelId: schema.alertDeliveries.channelId, at: max(schema.alertDeliveries.createdAt) })
    .from(schema.alertDeliveries)
    .where(and(inList(schema.alertDeliveries.channelId, held.map((h) => h.channelId)), eq(schema.alertDeliveries.kind, 'summary'), eq(schema.alertDeliveries.subject, 'pause')))
    .groupBy(schema.alertDeliveries.channelId)
  const link = (await knownPublicUrl('/tickets')) ?? sitePath('/tickets')
  for (const h of held) {
    const pausedAt = pauses.find((p) => p.channelId === h.channelId)?.at
    if (pausedAt && now - new Date(pausedAt).getTime() < CHANNEL_WINDOW_MS) continue
    await db
      .update(schema.alertDeliveries)
      .set({ status: 'skipped', lastError: 'Summed up after a pause' })
      .where(and(eq(schema.alertDeliveries.channelId, h.channelId), eq(schema.alertDeliveries.status, 'held'), lte(schema.alertDeliveries.createdAt, new Date(now))))
    const alert: SummaryAlert = { kind: 'summary', reason: 'release', count: Number(h.count), until: null, link }
    await sendDeliveries(event, await queueDeliveries([{ channelId: h.channelId, kind: 'summary', subject: 'release', alert }]))
  }
}

/** The every-minute job: sends deliveries that are due again, and summaries for channels whose pause ended. */
export async function processDueAlerts(event: H3Event) {
  await adoptLegacyRetries()
  await releaseHeldPages(event)
  const now = new Date()
  const due = await db
    .select()
    .from(schema.alertDeliveries)
    .where(and(eq(schema.alertDeliveries.status, 'pending'), lte(schema.alertDeliveries.nextAttemptAt, now)))
    .orderBy(asc(schema.alertDeliveries.nextAttemptAt))
    .limit(MAX_PER_RUN)
  if (!due.length) return { retried: 0 }
  const channels = await db.select().from(schema.alertChannels).where(inList(schema.alertChannels.id, [...new Set(due.map((d) => d.channelId))]))
  const cache = { monitors: new Map(), tickets: new Map() }
  let retried = 0
  for (const d of due) {
    // Claim it: another run (or a slow first send) mustn't send it too.
    const [claimed] = await db
      .update(schema.alertDeliveries)
      .set({ nextAttemptAt: new Date(now.getTime() + LEASE_MS) })
      .where(and(eq(schema.alertDeliveries.id, d.id), eq(schema.alertDeliveries.status, 'pending'), lte(schema.alertDeliveries.nextAttemptAt, now)))
      .returning()
    if (!claimed) continue
    const channel = channels.find((c) => c.id === d.channelId)
    const stale = await staleReason(claimed, channel, cache)
    if (stale) {
      await skip(d.id, stale)
      continue
    }
    const result = await attempt(event, claimed, channel!)
    retried++
    if (result.ok) log.info('alert retried', { channel: channel!.id, kind: d.kind, subject: d.subject, attempt: claimed.attempts + 1 })
    else if (result.gaveUp) {
      log.warn('alert retries used up', { channel: channel!.id, kind: d.kind, subject: d.subject })
      // Monitors told admins at the first failure, as before; a ticket page that never arrived is worth one more notice.
      if (d.kind !== 'monitor') await noticeChannelFailures(event, [result], d.kind === 'ticket' ? 'a page for an urgent ticket' : 'a summary of urgent tickets', true)
    }
  }
  return { retried }
}

/** Housekeeping (hourly): deliveries are kept a week. */
export async function pruneAlertDeliveries() {
  await db.delete(schema.alertDeliveries).where(lte(schema.alertDeliveries.createdAt, new Date(Date.now() - 7 * 86_400_000)))
}

// --- test and admin page ---------------------------------------------------------------------------------------------

/** Sends a test alert to one channel and throws its error, for Send test: a monitor alert, or an urgent ticket page. */
export async function testChannel(event: H3Event, id: number, kind: 'monitor' | 'ticket' = 'monitor') {
  const row = await db.query.alertChannels.findFirst({ where: eq(schema.alertChannels.id, id) })
  if (!row) throw createError({ status: 404, message: 'Channel not found' })
  const config = await loadConfig(row)
  if (!config) throw createError({ status: 400, message: 'The channel’s settings can’t be read' })
  const alert: Alert =
    kind === 'ticket'
      ? {
          ...ticketAlertFor(
            row.contentLevel,
            { id: 0, reference: '01TESTEXAMPLE0000', title: 'Checkout fails for every customer', info: 'Since 09:40 every payment ends with “Something went wrong”. Customers can’t check out at all.', reporter: 'Jane Doe' },
            'Emergency',
            false,
            publicUrl(event, '/tickets'),
          ),
          test: true,
        }
      : { kind: 'test', monitor: { id: 0, name: 'Example service', url: 'https://example.com' }, error: null, status: 200, since: new Date().toISOString(), downFor: 0, link: publicUrl(event, '/monitoring') }
  try {
    await send(event, config, alert)
    await db.update(schema.alertChannels).set({ lastSentAt: new Date(), lastError: null }).where(eq(schema.alertChannels.id, id))
  } catch (error) {
    const message = deliveryErrorText(error)
    await db.update(schema.alertChannels).set({ lastError: message }).where(eq(schema.alertChannels.id, id))
    throw createError({ status: 502, message: `The test failed: ${message}` })
  }
}

/**
 * Channels as the team sees them. Admins (`full`): what kind, where to (a host, addresses or numbers) and why the last
 * delivery failed, never keys or tokens. Everyone else on the team: the name, kind, whether it's on, which tickets it
 * takes and whether the last delivery failed; the config isn't even decrypted for them.
 */
export async function toChannelDTOs(rows: ChannelRow[], { full }: { full: boolean }): Promise<AlertChannelDTO[]> {
  return Promise.all(
    rows.map(async (r) => {
      const base = { id: r.id, name: r.name, type: r.type, enabled: r.enabled, tickets: r.tickets, contentLevel: r.contentLevel, lastSentAt: r.lastSentAt, failing: !!r.lastError }
      if (!full) return { ...base, target: null, lastError: null }
      const c = await loadConfig(r)
      const target =
        !c ? '—'
        : c.type === 'email' ? c.to.join(', ')
        : c.type === 'telegram' ? `chat ${c.chatId}`
        : c.type === 'whatsapp' || c.type === 'twilio' ? c.to.join(', ')
        : new URL(c.url).host
      return { ...base, target, lastError: r.lastError }
    }),
  )
}

/** Stores a channel's config encrypted; a signed webhook gets a fresh secret on creation. */
export async function encryptChannelConfig(config: ChannelConfig) {
  const value = config.type === 'webhook' && !config.secret ? { ...config, secret: newWebhookSecret() } : config
  return { stored: await encryptSecret(JSON.stringify(value)), secret: value.type === 'webhook' ? value.secret : undefined }
}
