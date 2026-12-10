import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { ulid } from 'ulid'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * Alert channels for monitoring (rfcs/0003-uptime-monitoring.md). Each is one HTTP request with the admin's own
 * credentials; Apprise (a self-hosted notifier) reaches 100+ more services without code here. Config is stored
 * encrypted because it holds keys and tokens.
 */
const log = useLogger('alerts')
const TIMEOUT_MS = 10_000

export interface MonitorAlert {
  kind: 'down' | 'up' | 'reminder' | 'test'
  monitor: { id: number; name: string; url: string }
  error: string | null
  status: number | null
  since: string
  /** Minutes down so far (reminder) or in total (up). */
  downFor: number
  link: string
}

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
  /** A Standard Webhooks–signed JSON POST, like Ticketer's own webhooks. */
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

export const channelBody = z.object({ name: z.string().trim().min(1).max(80), enabled: z.boolean().default(true), config: channelConfig })

const PLACEHOLDERS = ['monitor', 'status', 'kind', 'error', 'url', 'since', 'downFor', 'message', 'link'] as const

function message(a: MonitorAlert) {
  switch (a.kind) {
    case 'down':
      return `🔴 ${a.monitor.name} is down${a.error ? `: ${a.error}` : ''}`
    case 'reminder':
      return `🔴 ${a.monitor.name} is still down after ${a.downFor} min${a.error ? `: ${a.error}` : ''}`
    case 'up':
      return `🟢 ${a.monitor.name} is back up after ${a.downFor} min`
    case 'test':
      return `✅ Test alert from Ticketer for ${a.monitor.name}`
  }
}

function fill(template: string, a: MonitorAlert, json: boolean) {
  const values: Record<(typeof PLACEHOLDERS)[number], string> = {
    monitor: a.monitor.name,
    status: a.kind === 'up' || a.kind === 'test' ? 'up' : 'down',
    kind: a.kind,
    error: a.error ?? '',
    url: a.monitor.url,
    since: a.since,
    downFor: String(a.downFor),
    message: message(a),
    link: a.link,
  }
  // Inside JSON, values are escaped (without the surrounding quotes) so the template stays valid.
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, key: string) => {
    if (!(key in values)) return all
    const v = values[key as keyof typeof values]
    return json ? JSON.stringify(v).slice(1, -1) : v
  })
}

async function send(event: H3Event, c: ChannelConfig, a: MonitorAlert) {
  const text = message(a)
  const details = [a.error && a.kind !== 'up' ? `Error: ${a.error}` : '', a.link].filter(Boolean).join('\n')
  const post = async (url: string, init: RequestInit, checkUrl = true) => {
    if (checkUrl) {
      const problem = await webhookUrlProblem(url)
      if (problem) throw new Error(problem)
    }
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), ...init })
    if (!response.ok) throw new Error(`${response.status} ${(await response.text().catch(() => '')).slice(0, 200)}`)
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
    case 'ntfy':
      return post(c.url, {
        method: 'POST',
        headers: { title: `Ticketer: ${a.monitor.name}`, priority: a.kind === 'up' || a.kind === 'test' ? 'default' : c.priority, tags: a.kind === 'up' ? 'green_circle' : 'red_circle', click: a.link, ...(c.token ? { authorization: `Bearer ${c.token}` } : {}) },
        body: `${text}\n${a.error && a.kind !== 'up' ? `Error: ${a.error}` : ''}`.trim(),
      })
    case 'whatsapp':
      for (const to of c.to) {
        const body = c.template
          ? { messaging_product: 'whatsapp', to: to.replace(/^\+/, ''), type: 'template', template: { name: c.template, language: { code: c.language }, components: [{ type: 'body', parameters: [{ type: 'text', text: a.monitor.name }, { type: 'text', text: text }] }] } }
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
        ...json({ ...(c.urls ? { urls: c.urls } : {}), title: `Ticketer: ${a.monitor.name}`, body: `${text}\n${details}`, type: a.kind === 'up' || a.kind === 'test' ? 'success' : 'failure' }),
        headers: { 'content-type': 'application/json', ...(c.token ? { authorization: `Bearer ${c.token}` } : {}) },
      })
    case 'webhook': {
      const id = `alert_${ulid().toLowerCase()}`
      const timestamp = Math.floor(Date.now() / 1000)
      const body = JSON.stringify({ type: `monitor.${a.kind}`, timestamp: new Date().toISOString(), data: a })
      return post(c.url, { method: 'POST', headers: { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': String(timestamp), 'webhook-signature': await signWebhook(c.secret!, id, timestamp, body) }, body })
    }
    case 'http': {
      const isJson = Object.entries(c.headers).some(([k, v]) => k.toLowerCase() === 'content-type' && v.includes('json'))
      const headers = Object.fromEntries(Object.entries(c.headers).map(([k, v]) => [k, fill(v, a, false)]))
      return post(fill(c.url, { ...a, monitor: { ...a.monitor, name: encodeURIComponent(a.monitor.name) } }, false), {
        method: c.method,
        headers,
        ...(c.method === 'GET' ? {} : { body: fill(c.body, a, isJson) }),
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

export interface AlertResult {
  id: number
  name: string
  ok: boolean
  error: string | null
}

/**
 * Sends an alert to channels and returns how each enabled one did, so the caller can retry the failures. Failures
 * are also recorded on the channel, never thrown. Disabled and deleted channels are skipped.
 */
export async function sendAlerts(event: H3Event, channelIds: number[], alert: MonitorAlert): Promise<AlertResult[]> {
  if (!channelIds.length) return []
  const rows = await db.select().from(schema.alertChannels).where(inList(schema.alertChannels.id, channelIds))
  return Promise.all(
    rows
      .filter((r) => r.enabled)
      .map(async (row) => {
        try {
          const config = await loadConfig(row)
          if (!config) throw new Error('The channel’s settings can’t be read')
          await send(event, config, alert)
          await db.update(schema.alertChannels).set({ lastSentAt: new Date(), lastError: null }).where(eq(schema.alertChannels.id, row.id))
          return { id: row.id, name: row.name, ok: true, error: null }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          log.warn('alert failed', { channel: row.id, type: row.type, error: message })
          await db.update(schema.alertChannels).set({ lastError: message.slice(0, 300) }).where(eq(schema.alertChannels.id, row.id))
          return { id: row.id, name: row.name, ok: false, error: message.slice(0, 200) }
        }
      }),
  )
}

/** Sends a test alert to one channel and throws its error, for Send test. */
export async function testChannel(event: H3Event, id: number) {
  const row = await db.query.alertChannels.findFirst({ where: eq(schema.alertChannels.id, id) })
  if (!row) throw createError({ status: 404, message: 'Channel not found' })
  const config = await loadConfig(row)
  if (!config) throw createError({ status: 400, message: 'The channel’s settings can’t be read' })
  try {
    await send(event, config, { kind: 'test', monitor: { id: 0, name: 'Example service', url: 'https://example.com' }, error: null, status: 200, since: new Date().toISOString(), downFor: 0, link: (await knownPublicUrl('/monitoring')) ?? sitePath('/monitoring') })
    await db.update(schema.alertChannels).set({ lastSentAt: new Date(), lastError: null }).where(eq(schema.alertChannels.id, id))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await db.update(schema.alertChannels).set({ lastError: message.slice(0, 300) }).where(eq(schema.alertChannels.id, id))
    throw createError({ status: 502, message: `The test failed: ${message}` })
  }
}

/** Channels for the admin page: what kind, where to, never keys or tokens. */
export async function toChannelDTOs(rows: (typeof schema.alertChannels.$inferSelect)[]): Promise<AlertChannelDTO[]> {
  return Promise.all(
    rows.map(async (r) => {
      const c = await loadConfig(r)
      const target =
        !c ? '—'
        : c.type === 'email' ? c.to.join(', ')
        : c.type === 'telegram' ? `chat ${c.chatId}`
        : c.type === 'whatsapp' || c.type === 'twilio' ? c.to.join(', ')
        : new URL(c.url).host
      return { id: r.id, name: r.name, type: r.type, enabled: r.enabled, target, lastSentAt: r.lastSentAt, lastError: r.lastError }
    }),
  )
}

/** Stores a channel's config encrypted; a signed webhook gets a fresh secret on creation. */
export async function encryptChannelConfig(config: ChannelConfig) {
  const value = config.type === 'webhook' && !config.secret ? { ...config, secret: newWebhookSecret() } : config
  return { stored: await encryptSecret(JSON.stringify(value)), secret: value.type === 'webhook' ? value.secret : undefined }
}
