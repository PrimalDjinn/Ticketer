/**
 * The push relay. Ticketer servers can't hold the app publisher's FCM and APNs credentials, so they send each push here
 * (protocol: packages/push/src/relay.ts) and the relay delivers it:
 *
 *   POST /v1/send   signed with a relay key; up to 100 messages; answers a result per device token
 *   GET  /healthz   which providers are set up
 *
 * It authenticates servers by relay key (RELAY_KEYS, a secret for now; the control plane will issue keys later),
 * limits each key, and stores nothing: no tokens, no message content, no logs of either.
 */
import {
  APNS_PRODUCTION,
  APNS_SANDBOX,
  ApnsClient,
  FcmClient,
  LIMITS,
  RELAY_BATCH,
  parseRelayKeys,
  parseServiceAccount,
  verifyRelayRequest,
  type RelayMessage,
  type RelayResult,
} from '@ticketer/push'

export interface RelayEnv {
  /** Relay keys, `<id>.<secret>`, separated by commas or new lines. */
  RELAY_KEYS?: string
  /** The Firebase service account JSON of the app's Firebase project. */
  FCM_SERVICE_ACCOUNT?: string
  APNS_KEY_ID?: string
  APNS_TEAM_ID?: string
  /** The .p8 file's contents (PEM). */
  APNS_PRIVATE_KEY?: string
  APNS_TOPIC?: string
  APNS_ENVIRONMENT?: string
  RATE_LIMIT_PER_MINUTE?: string
  /** For tests and local runs: where FCM's OAuth and send requests and APNs requests go. */
  FCM_OAUTH_URL?: string
  FCM_API_URL?: string
  APNS_BASE_URL?: string
  /** Cloudflare's rate limiting binding (wrangler.jsonc), when deployed as a Worker. */
  RATE_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> }
}

export interface RelayDeps {
  /** fetch for FCM (Google's APIs speak HTTP/1.1 too). */
  fetch?: typeof fetch
  /** fetch for APNs, which needs HTTP/2: the Node server passes one built on node:http2. */
  apnsFetch?: typeof fetch
  now?: () => number
  log?: (message: string, fields?: Record<string, unknown>) => void
}

const MAX_BODY = 256 * 1024
const CONCURRENCY = 10

/** A fixed one-minute window of pushes per key, kept in memory (per Worker instance or Node process). */
class MinuteBudget {
  private windows = new Map<string, { start: number; used: number }>()
  private readonly perMinute: number
  constructor(perMinute: number) {
    this.perMinute = perMinute
  }

  /** Takes `count` from the key's budget; returns seconds to wait when it's spent. */
  take(key: string, count: number, now: number): number {
    const start = Math.floor(now / 60_000) * 60_000
    let window = this.windows.get(key)
    if (!window || window.start !== start) {
      window = { start, used: 0 }
      this.windows.set(key, window)
      if (this.windows.size > 10_000) this.windows.clear()
    }
    if (window.used + count > this.perMinute) return Math.ceil((start + 60_000 - now) / 1000)
    window.used += count
    return 0
  }
}

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
}

function validMessage(value: unknown): value is RelayMessage {
  if (!value || typeof value !== 'object') return false
  const m = value as Record<string, unknown>
  const text = (key: string, max: number, required = false) =>
    (m[key] === undefined && !required) ||
    (typeof m[key] === 'string' && (m[key] as string).length <= max && (!required || !!m[key]))
  return (
    (m.provider === 'fcm' || m.provider === 'apns') &&
    text('token', LIMITS.token, true) &&
    text('title', LIMITS.title, true) &&
    text('body', LIMITS.body) &&
    text('link', LIMITS.link) &&
    text('server', LIMITS.server) &&
    text('tag', LIMITS.tag)
  )
}

async function inBatches<T, R>(items: T[], size: number, run: (item: T) => Promise<R>) {
  const results: R[] = []
  for (let i = 0; i < items.length; i += size) results.push(...(await Promise.all(items.slice(i, i + size).map(run))))
  return results
}

/** Builds the relay's request handler for an environment. Clients and keys are made once per environment. */
export function createRelay(env: RelayEnv, deps: RelayDeps = {}) {
  const now = deps.now ?? Date.now
  const log = deps.log ?? ((message, fields) => console.log(JSON.stringify({ message, ...fields })))
  const keys = parseRelayKeys(env.RELAY_KEYS)
  const budget = new MinuteBudget(Number(env.RATE_LIMIT_PER_MINUTE) || 600)

  const fcm = env.FCM_SERVICE_ACCOUNT
    ? new FcmClient(parseServiceAccount(env.FCM_SERVICE_ACCOUNT), {
        fetch: deps.fetch,
        oauthUrl: env.FCM_OAUTH_URL || undefined,
        apiUrl: env.FCM_API_URL || undefined,
      })
    : null
  const apns =
    env.APNS_KEY_ID && env.APNS_TEAM_ID && env.APNS_PRIVATE_KEY
      ? new ApnsClient(
          { keyId: env.APNS_KEY_ID, teamId: env.APNS_TEAM_ID, privateKey: env.APNS_PRIVATE_KEY },
          {
            topic: env.APNS_TOPIC || 'llc.chiba.tenzi',
            baseUrl: env.APNS_BASE_URL || (env.APNS_ENVIRONMENT === 'sandbox' ? APNS_SANDBOX : APNS_PRODUCTION),
            ...((deps.apnsFetch ?? deps.fetch) && { fetch: deps.apnsFetch ?? deps.fetch }),
          },
        )
      : null

  async function deliver(message: RelayMessage): Promise<RelayResult> {
    const client = message.provider === 'fcm' ? fcm : apns
    if (!client) return { token: message.token, status: 'failed', error: `${message.provider}_not_configured` }
    const { provider: _provider, token, ...content } = message
    return { token, ...(await client.send(token, content)) }
  }

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/healthz')) {
      return json(200, { ok: true, service: 'ticketer-push-relay', fcm: !!fcm, apns: !!apns, keys: keys.size })
    }
    if (url.pathname !== '/v1/send') return json(404, { error: 'not_found' })
    if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' }, { allow: 'POST' })

    const length = Number(request.headers.get('content-length') ?? 0)
    if (length > MAX_BODY) return json(413, { error: 'too_large' })
    const body = await request.text()
    if (body.length > MAX_BODY) return json(413, { error: 'too_large' })

    const auth = await verifyRelayRequest(keys, request.headers, body, now())
    if (!auth.ok) {
      log('refused a request', { reason: auth.reason, key: request.headers.get('x-relay-key')?.slice(0, 64) ?? null })
      return json(401, { error: 'unauthorized', reason: auth.reason })
    }

    let messages: unknown
    try {
      messages = (JSON.parse(body) as { messages?: unknown }).messages
    } catch {
      return json(400, { error: 'invalid_json' })
    }
    if (!Array.isArray(messages) || !messages.length || messages.length > RELAY_BATCH)
      return json(400, { error: 'invalid_request', reason: `send 1 to ${RELAY_BATCH} messages` })
    if (!messages.every(validMessage))
      return json(400, {
        error: 'invalid_request',
        reason: 'a message is missing fields or has fields that are too long',
      })

    if (env.RATE_LIMITER && !(await env.RATE_LIMITER.limit({ key: auth.keyId })).success) {
      log('rate limited', { key: auth.keyId, by: 'requests' })
      return json(429, { error: 'rate_limited' }, { 'retry-after': '60' })
    }
    const wait = budget.take(auth.keyId, messages.length, now())
    if (wait) {
      log('rate limited', { key: auth.keyId, by: 'messages' })
      return json(429, { error: 'rate_limited' }, { 'retry-after': String(wait) })
    }

    const results = await inBatches(messages, CONCURRENCY, deliver)
    const count = (status: string) => results.filter((r) => r.status === status).length
    // Counts and error codes only: never tokens or content.
    log('delivered', {
      key: auth.keyId,
      sent: count('sent'),
      invalid: count('invalid'),
      failed: count('failed'),
      errors: [...new Set(results.flatMap((r) => (r.status === 'failed' && r.error ? [r.error] : [])))].slice(0, 5),
    })
    return json(200, { results })
  }
}
