import { describe, expect, it } from 'vitest'
import { parseRelayKey, signRelayRequest, type RelayMessage } from '@ticketer/push'
import { createRelay, type RelayEnv } from './relay.ts'

// Keys are generated per run: no key material in the repository.
async function pem(key: CryptoKey) {
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', key)) as ArrayBuffer)
  return `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----`
}

const KEY = 'rk_acme.0123456789abcdefghijklmnopqrstuvwxyzABCD'

async function setup(overrides: Partial<RelayEnv> = {}) {
  const rsa = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign'],
  )) as CryptoKeyPair
  const ec = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair
  const upstream: { url: string; body: string }[] = []
  const logs: Record<string, unknown>[] = []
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
    )
  }
  return { handle, send, upstream, logs, tick: (ms: number) => (clock += ms) }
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
    expect(await response.json()).toEqual({ ok: true, service: 'ticketer-push-relay', fcm: true, apns: true, keys: 2 })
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
