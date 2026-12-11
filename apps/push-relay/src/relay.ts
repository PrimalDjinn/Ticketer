/**
 * The push relay. Tenzi servers can't hold the app publisher's FCM and APNs credentials, so they send each push here
 * (protocol: packages/push/src/relay.ts) and the relay delivers it:
 *
 *   POST /v1/send   signed with a relay key; up to 100 messages; answers a result per device token
 *   GET  /healthz   which providers are set up
 *
 * It authenticates servers by relay key: keys the Tenzi control plane issues, whose secret it derives from the key id
 * with RELAY_KEY_SECRET (keys.ts), and keys listed in RELAY_KEYS. It refuses keys on the control plane's denylist,
 * reports how many pushes each issued key sent (control-plane.ts), limits each key per minute, and stores nothing: no
 * tokens, no message content, no logs of either.
 */
import {
  APNS_PRODUCTION,
  APNS_SANDBOX,
  ApnsClient,
  FcmClient,
  LIMITS,
  RELAY_BATCH,
  RELAY_HEADERS,
  parseRelayKeys,
  parseServiceAccount,
  verifyRelayRequest,
  type RelayMessage,
  type RelayResult,
} from '@tenzi/push'
import { ControlPlane, type DenylistCache } from './control-plane.ts'
import { DERIVED_KEY_ID, KeyDeriver, MIN_SECRET_LENGTH, keyKind, type KeyKind } from './keys.ts'

export interface RelayEnv {
  /** Relay keys, `<id>.<secret>`, separated by commas or new lines. */
  RELAY_KEYS?: string
  /** The control plane's TENZI_RELAY_KEY_SECRET: checks the keys it issues (`rkw_…`, `rks_…`). */
  RELAY_KEY_SECRET?: string
  /** The control plane's origin, such as https://tenzi.example.com: the denylist and usage reports. */
  CONTROL_PLANE_URL?: string
  /** The Firebase service account JSON of the app's Firebase project. */
  FCM_SERVICE_ACCOUNT?: string
  APNS_KEY_ID?: string
  APNS_TEAM_ID?: string
  /** The .p8 file's contents (PEM). */
  APNS_PRIVATE_KEY?: string
  APNS_TOPIC?: string
  APNS_ENVIRONMENT?: string
  /** Pushes per minute for keys listed in RELAY_KEYS (default 600). */
  RATE_LIMIT_PER_MINUTE?: string
  /** Pushes per minute for hosted workspaces' keys, `rkw_` (default: RATE_LIMIT_PER_MINUTE). */
  RATE_LIMIT_WORKSPACE_PER_MINUTE?: string
  /** Pushes per minute for self-hosted servers' keys, `rks_` (default 60). */
  RATE_LIMIT_SELF_HOSTED_PER_MINUTE?: string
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
  /** fetch for the control plane (default: `fetch`). */
  controlPlaneFetch?: typeof fetch
  /** Where the denylist is shared between instances: `caches.default` on Workers. */
  cache?: DenylistCache | null
  now?: () => number
  log?: (message: string, fields?: Record<string, unknown>) => void
}

/** Work to finish after the answer: Nitro's `event.waitUntil`, on Workers the runtime's `ctx.waitUntil`. */
export interface RelayContext {
  waitUntil(promise: Promise<unknown>): void
}

const MAX_BODY = 256 * 1024
const CONCURRENCY = 10

/** A fixed one-minute window of pushes per key, kept in memory (per Worker instance or Node process). */
class MinuteBudget {
  private windows = new Map<string, { start: number; used: number }>()

  /** Takes `count` from the key's budget of `perMinute`; returns seconds to wait when it's spent. */
  take(key: string, count: number, perMinute: number, now: number): number {
    const start = Math.floor(now / 60_000) * 60_000
    let window = this.windows.get(key)
    if (!window || window.start !== start) {
      window = { start, used: 0 }
      this.windows.set(key, window)
      if (this.windows.size > 10_000) this.windows.clear()
    }
    if (window.used + count > perMinute) return Math.ceil((start + 60_000 - now) / 1000)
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
  const budget = new MinuteBudget()
  const perMinute = (value: string | undefined, fallback: number) => {
    const n = Number(value)
    return Number.isInteger(n) && n > 0 ? n : fallback
  }
  const staticLimit = perMinute(env.RATE_LIMIT_PER_MINUTE, 600)
  const limits: Record<KeyKind, number> = {
    static: staticLimit,
    workspace: perMinute(env.RATE_LIMIT_WORKSPACE_PER_MINUTE, staticLimit),
    self_hosted: perMinute(env.RATE_LIMIT_SELF_HOSTED_PER_MINUTE, 60),
  }

  const master = env.RELAY_KEY_SECRET?.trim() ?? ''
  if (master && master.length < MIN_SECRET_LENGTH)
    log('RELAY_KEY_SECRET is shorter than 32 characters: keys from the control plane are refused')
  const deriver = master.length >= MIN_SECRET_LENGTH ? new KeyDeriver(master) : null
  let controlPlane: ControlPlane | null = null
  if (deriver && env.CONTROL_PLANE_URL) {
    try {
      controlPlane = new ControlPlane({
        url: new URL(env.CONTROL_PLANE_URL).origin,
        keys: deriver,
        fetch: deps.controlPlaneFetch ?? ((input, init) => fetch(input, init)),
        cache: deps.cache,
        now,
        log,
      })
    } catch {
      log('CONTROL_PLANE_URL is not a URL: no denylist and no usage reports')
    }
  } else if (deriver) log('CONTROL_PLANE_URL is not set: no denylist and no usage reports')

  /** The keys to check a request against: the derived one for an issued key id, RELAY_KEYS otherwise. */
  async function keysFor(id: string | null): Promise<Map<string, string>> {
    if (deriver && id && DERIVED_KEY_ID.test(id)) return new Map([[id, await deriver.secretFor(id)]])
    return keys
  }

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

  /** `GET /` and `GET /healthz`: which providers and key sources are set up. */
  function health(): Response {
    return json(200, {
      ok: true,
      service: 'tenzi-push-relay',
      fcm: !!fcm,
      apns: !!apns,
      keys: keys.size,
      derivedKeys: !!deriver,
      controlPlane: !!controlPlane,
    })
  }

  /**
   * `POST /v1/send`. With `ctx` (Workers), the denylist refresh and the usage report run after the answer, in
   * `ctx.waitUntil`; without it (Node), they run on their own and usage is reported on a timer.
   */
  async function send(request: Request, ctx?: RelayContext): Promise<Response> {
    const defer = (promise: Promise<unknown>) => {
      const quiet = promise.catch((error) => log('background work failed', { error: String(error) }))
      ctx?.waitUntil(quiet)
    }
    const length = Number(request.headers.get('content-length') ?? 0)
    if (length > MAX_BODY) return json(413, { error: 'too_large' })
    const body = await request.text()
    if (body.length > MAX_BODY) return json(413, { error: 'too_large' })

    const id = request.headers.get(RELAY_HEADERS.key)
    const auth = await verifyRelayRequest(await keysFor(id), request.headers, body, now())
    if (!auth.ok) {
      log('refused a request', { reason: auth.reason, key: request.headers.get('x-relay-key')?.slice(0, 64) ?? null })
      return json(401, { error: 'unauthorized', reason: auth.reason })
    }
    const kind = keyKind(auth.keyId)

    if (controlPlane && kind !== 'static') {
      const listed = await controlPlane.check(auth.keyId, defer)
      if (listed?.reason === 'revoked') {
        log('refused a request', { reason: 'revoked', key: auth.keyId })
        return json(401, { error: 'unauthorized', reason: 'revoked' })
      }
      if (listed) {
        const until = listed.until ?? now() + 24 * 60 * 60 * 1000
        log('refused a request', { reason: 'over_allowance', key: auth.keyId })
        return json(
          429,
          { error: 'over_allowance', until: new Date(until).toISOString() },
          { 'retry-after': String(Math.max(1, Math.ceil((until - now()) / 1000))) },
        )
      }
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
    const wait = budget.take(auth.keyId, messages.length, limits[kind], now())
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
    if (controlPlane) {
      controlPlane.count(auth.keyId, count('sent'))
      // On Workers, report after answering, at most once a minute; the Node server reports on a timer.
      if (ctx && controlPlane.reportDue()) defer(controlPlane.report())
    }
    return json(200, { results })
  }

  /** Any request: the health check, a push, or `404` and `405` for every other path and method. */
  async function handle(request: Request, ctx?: RelayContext): Promise<Response> {
    const url = new URL(request.url)
    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/healthz')) return health()
    if (url.pathname !== '/v1/send') return json(404, { error: 'not_found' })
    if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' }, { allow: 'POST' })
    return send(request, ctx)
  }

  /** Reports the pushes counted since the last report to the control plane (the Node server's timer). */
  async function reportUsage() {
    await controlPlane?.report()
  }

  return Object.assign(handle, { health, send, reportUsage })
}
