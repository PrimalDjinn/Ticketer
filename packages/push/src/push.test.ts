import { describe, expect, it } from 'vitest'
import {
  ApnsClient,
  FcmClient,
  FCM_SCOPE,
  apnsJwt,
  fromBase64url,
  parseRelayKey,
  parseRelayKeys,
  sendViaRelay,
  serviceAccountAssertion,
  signRelayRequest,
  toBase64url,
  verifyRelayRequest,
  type RelayMessage,
  type ServiceAccount,
} from './index.ts'

// Keys are generated for each run: no key material lives in the repository.
async function pem(key: CryptoKey) {
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', key)) as ArrayBuffer)
  const base64 = btoa(String.fromCharCode(...der))
  return `-----BEGIN PRIVATE KEY-----\n${base64.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`
}

async function rsaAccount() {
  const pair = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  const account: ServiceAccount = {
    project_id: 'tenzi-test',
    client_email: 'push@tenzi-test.iam.gserviceaccount.com',
    private_key: await pem(pair.privateKey),
  }
  return { account, publicKey: pair.publicKey }
}

function decodeJwt(jwt: string) {
  const [header, claims, signature] = jwt.split('.')
  const text = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64url(part)))
  return {
    header: text(header!),
    claims: text(claims!),
    signature: fromBase64url(signature!),
    input: new TextEncoder().encode(`${header}.${claims}`),
  }
}

const KEY = 'rk_test.0123456789abcdefghijklmnopqrstuvwxyzABCD'

describe('JWTs', () => {
  it('signs the FCM service account assertion with RS256', async () => {
    const { account, publicKey } = await rsaAccount()
    const now = Date.UTC(2026, 11, 10, 12)
    const jwt = decodeJwt(await serviceAccountAssertion(account, { now }))
    expect(jwt.header).toEqual({ typ: 'JWT', alg: 'RS256' })
    expect(jwt.claims).toEqual({
      iss: account.client_email,
      scope: FCM_SCOPE,
      aud: 'https://oauth2.googleapis.com/token',
      iat: now / 1000,
      exp: now / 1000 + 3600,
    })
    expect(await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, publicKey, jwt.signature, jwt.input)).toBe(true)
  })

  it('accepts a key with literal \\n sequences, as env files hold it', async () => {
    const { account } = await rsaAccount()
    const flat = { ...account, private_key: account.private_key.replace(/\n/g, '\\n') }
    await expect(serviceAccountAssertion(flat)).resolves.toMatch(/^ey/)
  })

  it('signs the APNs provider token with ES256', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair
    const jwt = decodeJwt(
      await apnsJwt(
        { keyId: 'ABC123DEFG', teamId: 'TEAM123456', privateKey: await pem(pair.privateKey) },
        1_800_000_000_000,
      ),
    )
    expect(jwt.header).toEqual({ kid: 'ABC123DEFG', alg: 'ES256' })
    expect(jwt.claims).toEqual({ iss: 'TEAM123456', iat: 1_800_000_000 })
    expect(jwt.signature.length).toBe(64) // JOSE r‖s, not DER
    expect(
      await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, jwt.signature, jwt.input),
    ).toBe(true)
  })

  it('refuses a key that is not PKCS #8', async () => {
    const { account } = await rsaAccount()
    await expect(apnsJwt({ keyId: 'A', teamId: 'B', privateKey: account.private_key })).rejects.toThrow(/P-256/)
  })
})

describe('relay signing', () => {
  const body = JSON.stringify({ messages: [{ provider: 'fcm', token: 't', title: 'Acme' }] })
  const keys = parseRelayKeys(`${KEY}, rk_other.${'x'.repeat(40)}`)

  it('verifies a signed request', async () => {
    const headers = new Headers(await signRelayRequest(parseRelayKey(KEY), body))
    expect(headers.get('x-relay-key')).toBe('rk_test')
    expect(await verifyRelayRequest(keys, headers, body)).toEqual({ ok: true, keyId: 'rk_test' })
  })

  it('refuses a changed body, an unknown key, an old timestamp and missing headers', async () => {
    const headers = new Headers(await signRelayRequest(parseRelayKey(KEY), body))
    expect(await verifyRelayRequest(keys, headers, body.replace('Acme', 'Evil'))).toEqual({
      ok: false,
      reason: 'bad_signature',
    })
    expect(await verifyRelayRequest(new Map([['rk_other', 'y'.repeat(40)]]), headers, body)).toEqual({
      ok: false,
      reason: 'unknown_key',
    })
    const old = new Headers(await signRelayRequest(parseRelayKey(KEY), body, Date.now() - 600_000))
    expect(await verifyRelayRequest(keys, old, body)).toEqual({ ok: false, reason: 'stale' })
    expect(await verifyRelayRequest(keys, new Headers(), body)).toEqual({ ok: false, reason: 'missing' })
  })

  it('refuses keys without a long enough secret', () => {
    expect(() => parseRelayKey('rk_test.short')).toThrow()
    expect(() => parseRelayKeys('nope')).toThrow()
  })

  it('round-trips base64url', () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 31) % 256)
    expect(fromBase64url(toBase64url(bytes))).toEqual(bytes)
  })
})

describe('relay client', () => {
  const message = (i: number): RelayMessage => ({
    provider: 'fcm',
    token: `token-${i}`,
    title: 'Acme',
    body: 'x'.repeat(900),
    link: '/tickets/1',
  })

  it('batches, signs every request and trims long fields', async () => {
    const keys = parseRelayKeys(KEY)
    const seen: { messages: RelayMessage[] }[] = []
    const fetch = (async (_url: string, init: RequestInit) => {
      const body = init.body as string
      expect(await verifyRelayRequest(keys, new Headers(init.headers), body)).toMatchObject({ ok: true })
      const json = JSON.parse(body) as { messages: RelayMessage[] }
      seen.push(json)
      return Response.json({
        results: json.messages.map((m) => ({ token: m.token, status: m.token === 'token-7' ? 'invalid' : 'sent' })),
      })
    }) as typeof globalThis.fetch
    const results = await sendViaRelay(
      { url: 'https://relay.example.com', key: KEY, fetch },
      Array.from({ length: 250 }, (_, i) => message(i)),
    )
    expect(seen.map((s) => s.messages.length)).toEqual([100, 100, 50])
    expect(seen[0]!.messages[0]!.body!.length).toBe(500)
    expect(results).toHaveLength(250)
    expect(results.filter((r) => r.status === 'invalid').map((r) => r.token)).toEqual(['token-7'])
  })

  it('tries again after a server error, and reports failure after the last try', async () => {
    let calls = 0
    const flaky = (async () =>
      ++calls < 2
        ? new Response('busy', { status: 503 })
        : Response.json({ results: [{ token: 'token-1', status: 'sent' }] })) as unknown as typeof fetch
    expect(
      await sendViaRelay({ url: 'https://relay.example.com/', key: KEY, fetch: flaky, sleep: async () => {} }, [
        message(1),
      ]),
    ).toEqual([{ token: 'token-1', status: 'sent' }])
    expect(calls).toBe(2)

    const down = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    const [result] = await sendViaRelay(
      { url: 'https://relay.example.com', key: KEY, fetch: down, sleep: async () => {} },
      [message(1)],
    )
    expect(result).toMatchObject({ status: 'failed', retryable: true, error: 'fetch failed' })
  })

  it('stops at once when the relay refuses the key', async () => {
    const refused = (async () => new Response('unknown key', { status: 401 })) as unknown as typeof fetch
    await expect(
      sendViaRelay({ url: 'https://relay.example.com', key: KEY, fetch: refused, sleep: async () => {} }, [message(1)]),
    ).rejects.toThrow(/401/)
  })
})

describe('FCM client', () => {
  it('trades the assertion for a token once and sends data-only messages', async () => {
    const { account } = await rsaAccount()
    const calls: { url: string; body: string; auth: string | null }[] = []
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body), auth: new Headers(init.headers).get('authorization') })
      if (url.endsWith('/token')) return Response.json({ access_token: 'ya29.test', expires_in: 3599 })
      if (JSON.parse(String(init.body)).message.token === 'gone')
        return Response.json(
          { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } },
          { status: 404 },
        )
      return Response.json({ name: 'projects/tenzi-test/messages/1' })
    }) as typeof globalThis.fetch
    const fcm = new FcmClient(account, { fetch, oauthUrl: 'http://mock/token', apiUrl: 'http://mock' })
    expect(
      await fcm.send('device-1', { title: 'Acme', body: 'Jane mentioned you', link: '/tickets/1', tag: '/tickets/1' }),
    ).toEqual({ status: 'sent' })
    expect(await fcm.send('gone', { title: 'Acme' })).toEqual({ status: 'invalid', error: 'UNREGISTERED' })
    expect(calls.filter((c) => c.url.endsWith('/token'))).toHaveLength(1)
    const sent = calls.find((c) => c.url === 'http://mock/v1/projects/tenzi-test/messages:send')!
    expect(sent.auth).toBe('Bearer ya29.test')
    expect(JSON.parse(sent.body)).toEqual({
      message: {
        token: 'device-1',
        data: { title: 'Acme', body: 'Jane mentioned you', link: '/tickets/1', tag: '/tickets/1' },
        android: { priority: 'high', ttl: '86400s', collapse_key: '/tickets/1' },
      },
    })
  })
})

describe('APNs client', () => {
  it('sends an alert and reports unregistered devices', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair
    const requests: { url: string; headers: Headers; body: unknown }[] = []
    const fetch = (async (url: string, init: RequestInit) => {
      requests.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) })
      return url.includes('ffff')
        ? Response.json({ reason: 'Unregistered' }, { status: 410 })
        : new Response(null, { status: 200 })
    }) as typeof globalThis.fetch
    const apns = new ApnsClient(
      { keyId: 'ABC123DEFG', teamId: 'TEAM123456', privateKey: await pem(pair.privateKey) },
      { topic: 'llc.chiba.tenzi', baseUrl: 'http://mock', fetch },
    )
    const live = 'a'.repeat(64)
    expect(await apns.send(live, { title: 'Acme', body: 'Hello', link: '/tickets/1' })).toEqual({ status: 'sent' })
    expect(await apns.send('f'.repeat(64), { title: 'Acme' })).toEqual({ status: 'invalid', error: 'Unregistered' })
    expect(await apns.send('not-hex', { title: 'Acme' })).toEqual({ status: 'invalid', error: 'BadDeviceToken' })
    expect(requests[0]!.url).toBe(`http://mock/3/device/${live}`)
    expect(requests[0]!.headers.get('apns-topic')).toBe('llc.chiba.tenzi')
    expect(requests[0]!.headers.get('authorization')).toMatch(/^bearer ey/)
    expect(requests[0]!.body).toEqual({
      aps: { alert: { title: 'Acme', body: 'Hello' }, sound: 'default' },
      link: '/tickets/1',
    })
  })
})
