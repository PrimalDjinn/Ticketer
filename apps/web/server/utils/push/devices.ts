/**
 * Pushes to the desktop and mobile app (rfcs/0005-hosted-service-and-native-apps.md, Push notifications). The app
 * registers its phone with the server it signed in to (POST /api/push/devices) and each notification is sent:
 *  - FCM (Android) and APNs (iOS): through the push relay (NUXT_PUSH_RELAY_URL and NUXT_PUSH_RELAY_KEY), because only
 *    the app's publisher may send to its phones. A server running its own build of the app can send FCM directly
 *    with that build's Firebase service account (NUXT_FCM_SERVICE_ACCOUNT). APNs goes through a relay only.
 *  - UnifiedPush (Android without Google services, e.g. through ntfy): straight to the phone's endpoint, encrypted like
 *    Web Push (RFC 8291) when the app gave keys.
 * Devices the push service reports as gone are forgotten. Failures are logged; the notification stays in the app.
 */
import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import {
  FcmClient,
  parseServiceAccount,
  sendViaRelay,
  type PushContent,
  type RelayMessage,
  type SendResult,
} from '@ticketer/push'
import { db, schema } from 'hub:db'
import { PUSH_CONTENT_MODES, pushContent, type PushContentMode, type PushNotice } from './payload'

const log = useLogger('push')

type DeviceRow = typeof schema.pushDevices.$inferSelect

// ---------------------------------------------------------------------------------------------------------------------
// Settings and configuration
// ---------------------------------------------------------------------------------------------------------------------

export const pushSettingsShape = z.object({ content: z.enum(PUSH_CONTENT_MODES).default('title') })

export async function pushSettings() {
  return (await getSetting('push', pushSettingsShape)) ?? pushSettingsShape.parse({})
}

export interface PushTransport {
  /** How Android pushes through FCM leave: the relay, this server's own Firebase project, or not at all. */
  fcm: 'relay' | 'direct' | null
  apns: 'relay' | null
  relayHost: string | null
  fcmProject: string | null
  problem: string | null
}

let fcmClient: { json: string; client: FcmClient } | null = null

function fcmDirect(): FcmClient | null {
  const json = useRuntimeConfig().fcmServiceAccount
  if (!json) return null
  if (fcmClient?.json !== json) fcmClient = { json, client: new FcmClient(parseServiceAccount(json)) }
  return fcmClient.client
}

function relayConfig() {
  const { relayUrl, relayKey } = useRuntimeConfig().push
  return relayUrl && relayKey ? { url: relayUrl, key: relayKey } : null
}

/** How pushes leave this server, for Settings > Push notifications. */
export function pushTransport(): PushTransport {
  const relay = relayConfig()
  let direct: FcmClient | null = null
  let problem: string | null = null
  try {
    direct = fcmDirect()
  } catch (error) {
    problem = `NUXT_FCM_SERVICE_ACCOUNT: ${error instanceof Error ? error.message : String(error)}`
  }
  let relayHost: string | null = null
  if (relay) {
    try {
      relayHost = new URL(relay.url).host
    } catch {
      problem ??= 'NUXT_PUSH_RELAY_URL is not a valid address'
    }
  }
  return {
    fcm: direct ? 'direct' : relayHost ? 'relay' : null,
    apns: relayHost ? 'relay' : null,
    relayHost,
    fcmProject: direct?.account.project_id ?? null,
    problem,
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------------------------------------------------

type Outcome = 'sent' | 'gone' | 'failed'

async function sendUnifiedPush(device: DeviceRow, content: PushContent, subject: string): Promise<Outcome> {
  if (device.p256dh && device.auth) {
    return sendPush(
      { endpoint: device.token, p256dh: device.p256dh, auth: device.auth },
      { ...content, body: content.body ?? '' },
      { subject, urgency: 'high' },
    )
  }
  // A distributor without Web Push encryption takes the JSON as it is.
  try {
    const response = await fetch(device.token, {
      method: 'POST',
      headers: { 'content-type': 'application/json', TTL: '86400', Urgency: 'high' },
      body: JSON.stringify(content),
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    })
    if (response.ok) return 'sent'
    if (response.status === 404 || response.status === 410) return 'gone'
    log.warn('UnifiedPush endpoint refused a message', { host: new URL(device.token).host, status: response.status })
  } catch (error) {
    log.warn('UnifiedPush failed', {
      host: new URL(device.token).host,
      error: error instanceof Error ? error.message : String(error),
    })
  }
  return 'failed'
}

async function sendFcmDirect(client: FcmClient, device: DeviceRow, content: PushContent): Promise<SendResult> {
  let result = await client.send(device.token, content)
  if (result.status === 'failed' && result.retryable) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    result = await client.send(device.token, content)
  }
  return result
}

const outcomeOf = (result: SendResult): Outcome => (result.status === 'invalid' ? 'gone' : result.status)

/**
 * Sends each device its push and tidies up afterwards: gone devices are deleted, delivered ones get `lastSentAt`.
 * Returns how many were sent, failed and removed.
 */
export async function sendToDevices(event: H3Event, items: { device: DeviceRow; content: PushContent }[]) {
  const outcomes = new Map<number, Outcome>()
  if (!items.length) return { sent: 0, failed: 0, removed: 0 }
  const subject = siteOrigin(event)
  const relay = relayConfig()
  let direct: FcmClient | null = null
  try {
    direct = fcmDirect()
  } catch (error) {
    log.error('NUXT_FCM_SERVICE_ACCOUNT is unusable', error instanceof Error ? error.message : String(error))
  }

  const viaRelay: { item: (typeof items)[number]; message: RelayMessage }[] = []
  const unconfigured = new Set<string>()
  await Promise.all(
    items.map(async (item) => {
      const { device, content } = item
      if (device.provider === 'unifiedpush') outcomes.set(device.id, await sendUnifiedPush(device, content, subject))
      else if (device.provider === 'fcm' && direct)
        outcomes.set(device.id, outcomeOf(await sendFcmDirect(direct, device, content)))
      else if (relay) viaRelay.push({ item, message: { provider: device.provider, token: device.token, ...content } })
      else {
        unconfigured.add(device.provider)
        outcomes.set(device.id, 'failed')
      }
    }),
  )
  if (unconfigured.size) log.warn('no push relay is set up; phone pushes are skipped', { providers: [...unconfigured] })

  if (viaRelay.length && relay) {
    try {
      const results = await sendViaRelay(
        { ...relay, userAgent: 'Ticketer push' },
        viaRelay.map((v) => v.message),
      )
      viaRelay.forEach(({ item }, i) => outcomes.set(item.device.id, outcomeOf(results[i] ?? { status: 'failed' })))
      const errors = results.filter((r) => r.status === 'failed').map((r) => r.error ?? 'unknown')
      if (errors.length)
        log.warn('the push relay could not deliver some pushes', {
          failed: errors.length,
          errors: [...new Set(errors)].slice(0, 5),
        })
    } catch (error) {
      log.error('the push relay refused the request', error instanceof Error ? error.message : String(error))
      for (const { item } of viaRelay) outcomes.set(item.device.id, 'failed')
    }
  }

  const gone = [...outcomes].filter(([, o]) => o === 'gone').map(([id]) => id)
  const sent = [...outcomes].filter(([, o]) => o === 'sent').map(([id]) => id)
  if (gone.length) {
    await db.delete(schema.pushDevices).where(inList(schema.pushDevices.id, gone))
    log.info('forgot phones the push service no longer knows', { count: gone.length })
  }
  if (sent.length)
    await db.update(schema.pushDevices).set({ lastSentAt: new Date() }).where(inList(schema.pushDevices.id, sent))
  return { sent: sent.length, failed: outcomes.size - sent.length - gone.length, removed: gone.length }
}

/** Phone pushes for freshly stored notifications (called by `notify` after the response). */
export async function pushToDevices(
  event: H3Event,
  notices: (PushNotice & { userId: string })[],
  options: { skipUserIds?: Set<string> } = {},
) {
  const userIds = [...new Set(notices.map((n) => n.userId))].filter((id) => !options.skipUserIds?.has(id))
  if (!userIds.length) return
  const devices = await db.select().from(schema.pushDevices).where(inList(schema.pushDevices.userId, userIds))
  if (!devices.length) return
  const [{ content: mode }, branding] = await Promise.all([pushSettings(), readBranding()])
  const appName = brandName(branding, event)
  const server = publicRoot(event)
  const items = devices.flatMap((device) =>
    notices
      .filter((n) => n.userId === device.userId)
      .map((notice) => ({ device, content: pushContent(notice, { mode: mode as PushContentMode, appName, server }) })),
  )
  await sendToDevices(event, items)
}

/** The person's registered phones, for the test button. */
export async function devicesOf(userId: string) {
  return db.select().from(schema.pushDevices).where(eq(schema.pushDevices.userId, userId))
}
