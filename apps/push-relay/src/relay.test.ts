import { describe, expect, it } from 'vitest'
import { parseRelayKey, signRelayRequest, type RelayMessage } from '@ticketer/push'
import { KeyDeriver } from './keys.ts'
import { createRelay, type RelayEnv } from './relay.ts'

// Keys are generated per run: no key material in the repository.
async function pem(key: CryptoKey) {
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', key)) as ArrayBuffer)
  return `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----`
}

const KEY = 'rk_acme.0123456789abcdefghijklmnopqrstuvwxyzABCD'
// A test value, not a real secret: the control plane's TENZI_RELAY_KEY_SECRET.
const MASTER = 'relay-master-secret-for-tests-0123456789abcdef'
const WORKSPACE = 'rkw_abcdefghij234567klmn'
const SELF_HOSTED = 'rks_zyxwvutsrq765432ponm'
const REVOKED = 'rkw_revokedrevokedrevokk'
const OVER = 'rks_overoveroveroveroee'.padEnd(24, 'e')
const issued = async (id: string) => `${id}.${await new KeyDeriver(MASTER).secretFor(id)}`

async function setup(overrides: Partial<RelayEnv> = {}) {
  const rsa = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign'],
  )) as CryptoKeyPair
  const ec = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair
  const upstream: { url: string; body: string }[] = []
  const logs: Record<string, unknown>[] = []
  const controlPlane = { calls: [] as { path: string; body: unknown }[], down: false }
  const controlPlaneFetch = (async (url: string, init: RequestInit = {}) => {
    controlPlane.calls.push({ path: new URL(url).pathname, body: init.body ? JSON.parse(String(init.body)) : null })
    if (controlPlane.down) throw new TypeError('fetch failed')
    return Response.json({
      generatedAt: new Date(clock).toISOString(),
      entries: [
        { id: REVOKED, reason: 'revoked', until: null },
        { id: OVER, reason: 'quota', until: '2027-01-01T00:00:00.000Z' },
      ],
      ...(url.endsWith('/usage') && { recorded: 1, overAllowance: [] }),
    })
  }) as typeof globalThis.fetch
  const background: Promise<unknown>[] = []
  const ctx = { waitUntil: (promise: Promise<unknown>) => void background.push(promise) }
  const fetch = (async (url: string, init: RequestInit) => {
    upstream.push({ url, body: String(init.body) })
    if (url === 'http://google.mock/token') return Response.json({ access_token: 'ya29.mock', expires_in: 3600 })
    if (url.startsWith('http://fcm.mock/')) {
      const token = JSON.parse(String(init.body)).message.token as string
      return token === 'fcm-gone'
        ? Response.json({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 })
        : Response.json({ name: 'm/1' })
    }
    if (url.startsWith('http://apple.mock/3/device/')) return new Response(null, { status: 200 })
    return new Response('unexpected', { status: 500 })
  }) as typeof globalThis.fetch
  let clock = Date.UTC(2026, 11, 10, 12, 0, 5)
  const env: RelayEnv = {
    RELAY_KEYS: `${KEY}\nrk_other.${'z'.repeat(40)}`,
    FCM_SERVICE_ACCOUNT: JSON.stringify({
      project_id: 'tenzi',
      client_email: 'relay@tenzi.iam.gserviceaccount.com',
      private_key: await pem(rsa.privateKey),
    }),
    FCM_OAUTH_URL: 'http://google.mock/token',
    FCM_API_URL: 'http://fcm.mock',
    APNS_KEY_ID: 'ABC123DEFG',
    APNS_TEAM_ID: 'TEAM123456',
    APNS_PRIVATE_KEY: await pem(ec.privateKey),
    APNS_BASE_URL: 'http://apple.mock',
    RATE_LIMIT_PER_MINUTE: '5',
    ...overrides,
  }
  const handle = createRelay(env, {
    fetch,
    controlPlaneFetch,
    now: () => clock,
    log: (message, fields) => logs.push({ message, ...fields }),
  })
  async function send(messages: RelayMessage[], key = KEY, options: { tamper?: boolean } = {}) {
    const body = JSON.stringify({ messages })
    const headers = await signRelayRequest(parseRelayKey(key), body, clock)
    return handle(
      new Request('http://relay.test/v1/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: options.tamper ? body.replace('Acme', 'Evil') : body,
      }),
      ctx,
    )
  }
  const settle = () => Promise.all(background.splice(0))
  return { handle, send, upstream, logs, controlPlane, settle, tick: (ms: number) => (clock += ms) }
}

const fcm = (token: string): RelayMessage => ({
  provider: 'fcm',
  token,
  title: 'Acme',
  body: 'Jane mentioned you',
  link: '/tickets/1',
  server: 'https://tickets.example.com',
})

describe('push relay', () => {
  it('forwards signed requests to FCM and APNs and reports each token', async () => {
    const { send, upstream, logs } = await setup()
    const response = await send([
      fcm('fcm-1'),
      fcm('fcm-gone'),
      { provider: 'apns', token: 'a'.repeat(64), title: 'Acme', link: '/tickets/2' },
    ])
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      results: [
        { token: 'fcm-1', status: 'sent' },
        { token: 'fcm-gone', status: 'invalid', error: 'UNREGISTERED' },
        { token: 'a'.repeat(64), status: 'sent' },
      ],
    })
    const sent = upstream.filter((u) => u.url === 'http://fcm.mock/v1/projects/tenzi/messages:send')
    expect(sent).toHaveLength(2)
    expect(JSON.parse(sent[0]!.body).message.data).toEqual({
      title: 'Acme',
      body: 'Jane mentioned you',
      link: '/tickets/1',
      server: 'https://tickets.example.com',
    })
    expect(upstream.some((u) => u.url === `http://apple.mock/3/device/${'a'.repeat(64)}`)).toBe(true)
    // Logs hold counts, never tokens or content.
    expect(JSON.stringify(logs)).not.toMatch(/fcm-1|Jane|tickets/)
    expect(logs.at(-1)).toMatchObject({ message: 'delivered', key: 'rk_acme', sent: 2, invalid: 1, failed: 0 })
  })

  it('refuses unsigned, tampered, stale and unknown-key requests', async () => {
    const { handle, send, tick, upstream } = await setup()
    const plain = await handle(
      new Request('http://relay.test/v1/send', { method: 'POST', body: JSON.stringify({ messages: [fcm('x')] }) }),
    )
    expect(plain.status).toBe(401)
    expect((await send([fcm('x')], KEY, { tamper: true })).status).toBe(401)
    expect((await send([fcm('x')], `rk_stranger.${'q'.repeat(40)}`)).status).toBe(401)
    // A captured request can't be replayed later: the timestamp is checked against the relay's clock.
    const body = JSON.stringify({ messages: [fcm('x')] })
    const headers = await signRelayRequest(parseRelayKey(KEY), body, Date.UTC(2026, 11, 10, 12))
    tick(10 * 60_000)
    expect((await handle(new Request('http://relay.test/v1/send', { method: 'POST', headers, body }))).status).toBe(401)
    expect(upstream).toHaveLength(0)
  })

  it('limits each key per minute and says when to come back', async () => {
    const { send, tick } = await setup()
    expect((await send([fcm('1'), fcm('2'), fcm('3')])).status).toBe(200)
    const limited = await send([fcm('4'), fcm('5'), fcm('6')])
    expect(limited.status).toBe(429)
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0)
    // Another key has its own budget.
    expect((await send([fcm('7')], `rk_other.${'z'.repeat(40)}`)).status).toBe(200)
    tick(60_000)
    expect((await send([fcm('4'), fcm('5')])).status).toBe(200)
  })

  it('uses the Cloudflare rate limiting binding when there is one', async () => {
    const { send } = await setup({ RATE_LIMITER: { limit: async ({ key }) => ({ success: key !== 'rk_acme' }) } })
    expect((await send([fcm('1')])).status).toBe(429)
  })

  it('checks the messages', async () => {
    const { send } = await setup()
    expect((await send([])).status).toBe(400)
    expect((await send([{ ...fcm('1'), title: 'x'.repeat(500) }])).status).toBe(400)
    expect((await send([{ ...fcm('1'), provider: 'sms' as 'fcm' }])).status).toBe(400)
    expect((await send(Array.from({ length: 101 }, (_, i) => fcm(String(i))))).status).toBe(400)
  })

  it('answers failed for a provider that is not set up', async () => {
    const { send } = await setup({ APNS_KEY_ID: undefined })
    const response = await send([{ provider: 'apns', token: 'b'.repeat(64), title: 'Acme' }])
    expect(await response.json()).toEqual({
      results: [{ token: 'b'.repeat(64), status: 'failed', error: 'apns_not_configured' }],
    })
  })

  it('reports its health without secrets', async () => {
    const { handle } = await setup()
    const response = await handle(new Request('http://relay.test/healthz'))
    expect(await response.json()).toEqual({
      ok: true,
      service: 'ticketer-push-relay',
      fcm: true,
      apns: true,
      keys: 2,
      derivedKeys: false,
      controlPlane: false,
    })
  })
})

describe('keys from the control plane', () => {
  const withControlPlane = (overrides: Partial<RelayEnv> = {}) =>
    setup({
      RELAY_KEY_SECRET: MASTER,
      CONTROL_PLANE_URL: 'https://tenzi.example.com',
      RATE_LIMIT_PER_MINUTE: '600',
      ...overrides,
    })

  it('delivers for an issued key without listing it, and refuses a forged one', async () => {
    const { send, upstream, handle } = await withControlPlane()
    expect((await send([fcm('1')], await issued(WORKSPACE))).status).toBe(200)
    expect((await send([fcm('2')], await issued(SELF_HOSTED))).status).toBe(200)
    const forged = await send([fcm('3')], `${WORKSPACE}.${'A'.repeat(43)}`)
    expect(forged.status).toBe(401)
    expect(await forged.json()).toEqual({ error: 'unauthorized', reason: 'bad_signature' })
    // Keys listed in RELAY_KEYS still work alongside.
    expect((await send([fcm('4')])).status).toBe(200)
    expect(upstream.filter((u) => u.url.startsWith('http://fcm.mock/'))).toHaveLength(3)
    const health = await (await handle(new Request('http://relay.test/healthz'))).json()
    expect(health).toMatchObject({ derivedKeys: true, controlPlane: true })
  })

  it("refuses issued keys without RELAY_KEY_SECRET, or with one that's too short", async () => {
    for (const RELAY_KEY_SECRET of [undefined, 'short']) {
      const { send } = await withControlPlane({ RELAY_KEY_SECRET })
      const response = await send([fcm('1')], await issued(WORKSPACE))
      expect(await response.json()).toEqual({ error: 'unauthorized', reason: 'unknown_key' })
    }
  })

  it('refuses a revoked key with 401 and a key over its allowance with 429 until the date the list gives', async () => {
    const { send, upstream, controlPlane } = await withControlPlane()
    const revoked = await send([fcm('1')], await issued(REVOKED))
    expect(revoked.status).toBe(401)
    expect(await revoked.json()).toEqual({ error: 'unauthorized', reason: 'revoked' })
    const over = await send([fcm('1')], await issued(OVER))
    expect(over.status).toBe(429)
    expect(await over.json()).toEqual({ error: 'over_allowance', until: '2027-01-01T00:00:00.000Z' })
    // The test clock is 2026-12-10T12:00:05Z.
    expect(over.headers.get('retry-after')).toBe(
      String((Date.UTC(2027, 0, 1) - Date.UTC(2026, 11, 10, 12, 0, 5)) / 1000),
    )
    expect(upstream).toHaveLength(0)
    expect(controlPlane.calls.map((c) => c.path)).toEqual(['/api/relay/denylist'])
  })

  it('a forged request for a listed key is refused for its signature, before the denylist is read', async () => {
    const { send, controlPlane } = await withControlPlane()
    expect(await (await send([fcm('1')], `${REVOKED}.${'A'.repeat(43)}`)).json()).toMatchObject({
      reason: 'bad_signature',
    })
    expect(controlPlane.calls).toHaveLength(0)
  })

  it('reports delivered pushes per issued key after answering, about once a minute', async () => {
    const { send, settle, controlPlane, tick } = await withControlPlane()
    await send([fcm('1'), fcm('fcm-gone')], await issued(SELF_HOSTED))
    await settle()
    expect(controlPlane.calls.at(-1)).toEqual({
      path: '/api/relay/usage',
      body: { month: '2026-12', counts: { [SELF_HOSTED]: 1 } },
    })
    await send([fcm('2')], await issued(SELF_HOSTED))
    await send([fcm('3'), fcm('4')], await issued(WORKSPACE))
    await send([fcm('5')])
    await settle()
    expect(controlPlane.calls.filter((c) => c.path === '/api/relay/usage')).toHaveLength(1)
    tick(60_000)
    await send([fcm('6')], await issued(WORKSPACE))
    await settle()
    // Static keys (RELAY_KEYS) aren't reported.
    expect(controlPlane.calls.at(-1)).toEqual({
      path: '/api/relay/usage',
      body: { month: '2026-12', counts: { [SELF_HOSTED]: 1, [WORKSPACE]: 3 } },
    })
  })

  it('reportUsage sends the counts on demand (the Node server, on a timer)', async () => {
    const { handle, controlPlane } = await withControlPlane()
    const body = JSON.stringify({ messages: [fcm('1')] })
    const headers = await signRelayRequest(
      parseRelayKey(await issued(WORKSPACE)),
      body,
      Date.UTC(2026, 11, 10, 12, 0, 5),
    )
    // No ctx, as on Node: nothing is reported with the request.
    await handle(new Request('http://relay.test/v1/send', { method: 'POST', headers, body }))
    expect(controlPlane.calls.map((c) => c.path)).toEqual(['/api/relay/denylist'])
    await handle.reportUsage()
    expect(controlPlane.calls.at(-1)).toEqual({
      path: '/api/relay/usage',
      body: { month: '2026-12', counts: { [WORKSPACE]: 1 } },
    })
  })

  it('keeps delivering when the control plane is down', async () => {
    const { send, settle, controlPlane, logs } = await withControlPlane()
    controlPlane.down = true
    expect((await send([fcm('1')], await issued(WORKSPACE))).status).toBe(200)
    await settle()
    expect(logs.map((l) => l.message)).toEqual(
      expect.arrayContaining(['could not fetch the denylist', 'could not report usage', 'delivered']),
    )
  })

  it('limits self-hosted keys to 60 pushes a minute, workspace keys and listed keys to their own budgets', async () => {
    const { send, tick } = await withControlPlane({
      RATE_LIMIT_PER_MINUTE: '150',
      RATE_LIMIT_WORKSPACE_PER_MINUTE: '200',
    })
    const batch = (n: number) => Array.from({ length: n }, (_, i) => fcm(`t${i}`))
    const selfHosted = await issued(SELF_HOSTED)
    expect((await send(batch(60), selfHosted)).status).toBe(200)
    expect((await send(batch(1), selfHosted)).status).toBe(429)
    const workspace = await issued(WORKSPACE)
    expect((await send(batch(100), workspace)).status).toBe(200)
    expect((await send(batch(100), workspace)).status).toBe(200)
    expect((await send(batch(1), workspace)).status).toBe(429)
    expect((await send(batch(100))).status).toBe(200)
    expect((await send(batch(50))).status).toBe(200)
    expect((await send(batch(1))).status).toBe(429)
    tick(60_000)
    expect((await send(batch(60), selfHosted)).status).toBe(200)
  })

  it('takes the self-hosted limit from RATE_LIMIT_SELF_HOSTED_PER_MINUTE', async () => {
    const { send } = await withControlPlane({ RATE_LIMIT_SELF_HOSTED_PER_MINUTE: '2' })
    const selfHosted = await issued(SELF_HOSTED)
    expect((await send([fcm('1'), fcm('2')], selfHosted)).status).toBe(200)
    expect((await send([fcm('3')], selfHosted)).status).toBe(429)
  })
})

describe('HTTP/2 fetch (APNs from the Node server)', () => {
  it('sends a request over HTTP/2 and reads the answer', async () => {
    const { createServer } = await import('node:http2')
    const { http2Fetch } = await import('./http2-fetch.ts')
    const seen: Record<string, unknown>[] = []
    const server = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        seen.push({
          method: req.method,
          path: req.url,
          topic: req.headers['apns-topic'],
          version: req.httpVersion,
          body,
        })
        res.writeHead(410, { 'content-type': 'application/json', 'apns-id': 'x' }).end('{"reason":"Unregistered"}')
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    try {
      const response = await http2Fetch(`http://127.0.0.1:${port}/3/device/abc`, {
        method: 'POST',
        headers: { 'apns-topic': 'llc.chiba.tenzi' },
        body: '{"aps":{}}',
      })
      expect(response.status).toBe(410)
      expect(response.headers.get('apns-id')).toBe('x')
      expect(await response.json()).toEqual({ reason: 'Unregistered' })
      expect(seen).toEqual([
        { method: 'POST', path: '/3/device/abc', topic: 'llc.chiba.tenzi', version: '2.0', body: '{"aps":{}}' },
      ])
    } finally {
      server.close()
    }
  })
})
