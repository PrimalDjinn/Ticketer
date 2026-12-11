// The Nitro routes (server/routes), mounted the way Nitro mounts them: one router, the catch-all last. src/relay.test.ts
// covers the relay itself; this checks the paths, methods, status codes and headers the routes answer with, and that
// on Workers they use the Worker's environment and event.waitUntil.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, createRouter, defineEventHandler, toWebHandler, type H3Event } from 'h3'
import { parseRelayKey, signRelayRequest } from '@tenzi/push'
import { KeyDeriver } from '../src/keys.ts'
import type { RelayEnv } from '../src/relay.ts'
import catchAll from './routes/[...].ts'
import healthz from './routes/healthz.get.ts'
import index from './routes/index.get.ts'
import send from './routes/v1/send.post.ts'

// Test values, not real secrets.
const KEY = 'rk_routes.0123456789abcdefghijklmnopqrstuvwxyzABCD'
const MASTER = 'relay-master-secret-for-route-tests-0123456789'
const WORKSPACE = 'rkw_routesroutesroutesro'

async function pem(key: CryptoKey) {
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', key)) as ArrayBuffer)
  return `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----`
}

/** The routes as Nitro mounts them, with `env` as the Worker's environment (event.context.cloudflare.env). */
async function setup() {
  const rsa = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign'],
  )) as CryptoKeyPair
  const calls: string[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input instanceof Request ? input.url : input)
    calls.push(url)
    if (url === 'http://google.mock/token') return Response.json({ access_token: 'ya29.mock', expires_in: 3600 })
    if (url.startsWith('http://fcm.mock/')) return Response.json({ name: 'm/1' })
    if (url.startsWith('http://control.mock/api/relay/'))
      return Response.json({ generatedAt: new Date().toISOString(), entries: [], recorded: 1, overAllowance: [] })
    return new Response(`unexpected ${init.method ?? 'GET'} ${url}`, { status: 500 })
  })
  const env: RelayEnv = {
    RELAY_KEYS: KEY,
    RELAY_KEY_SECRET: MASTER,
    CONTROL_PLANE_URL: 'http://control.mock',
    FCM_SERVICE_ACCOUNT: JSON.stringify({
      project_id: 'tenzi',
      client_email: 'relay@tenzi.iam.gserviceaccount.com',
      private_key: await pem(rsa.privateKey),
    }),
    FCM_OAUTH_URL: 'http://google.mock/token',
    FCM_API_URL: 'http://fcm.mock',
  }
  const background: Promise<unknown>[] = []
  const app = createApp()
  app.use(
    defineEventHandler((event: H3Event) => {
      event.context.cloudflare = { env }
      event.waitUntil = (promise: Promise<unknown>) => void background.push(promise)
    }),
  )
  const router = createRouter()
  router.use('/', index, 'get')
  router.use('/healthz', healthz, 'get')
  router.use('/v1/send', send, 'post')
  router.use('/**', catchAll)
  app.use(router)
  const fetchRoute = toWebHandler(app)
  const request = (path: string, init?: RequestInit) => fetchRoute(new Request(`http://relay.test${path}`, init))
  return { request, calls, background }
}

async function signed(key: string, body: string) {
  return { 'content-type': 'application/json', ...(await signRelayRequest(parseRelayKey(key), body)) }
}

afterEach(() => void vi.unstubAllGlobals())

describe('the Nitro routes', () => {
  it('answer the health check on / and /healthz with the Worker environment', async () => {
    const { request } = await setup()
    for (const path of ['/', '/healthz']) {
      const response = await request(path)
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('application/json')
      expect(await response.json()).toEqual({
        ok: true,
        service: 'tenzi-push-relay',
        fcm: true,
        apns: false,
        keys: 1,
        derivedKeys: true,
        controlPlane: true,
      })
    }
  })

  it('answer 404 for other paths and methods, and 405 with Allow for GET /v1/send', async () => {
    const { request } = await setup()
    for (const [path, method] of [
      ['/nope', 'GET'],
      ['/healthz', 'POST'],
      ['/', 'DELETE'],
      ['/v1/send/extra', 'POST'],
    ] as const) {
      const response = await request(path, { method })
      expect([path, method, response.status]).toEqual([path, method, 404])
      expect(await response.json()).toEqual({ error: 'not_found' })
    }
    const wrong = await request('/v1/send')
    expect(wrong.status).toBe(405)
    expect(wrong.headers.get('allow')).toBe('POST')
    expect(await wrong.json()).toEqual({ error: 'method_not_allowed' })
  })

  it('deliver a signed push, refuse a forged one, and report usage in event.waitUntil', async () => {
    const { request, calls, background } = await setup()
    const body = JSON.stringify({
      messages: [{ provider: 'fcm', token: 'fcm-1', title: 'Acme', server: 'https://tickets.example.com' }],
    })
    const sent = await request('/v1/send', { method: 'POST', headers: await signed(KEY, body), body })
    expect(sent.status).toBe(200)
    expect(await sent.json()).toEqual({ results: [{ token: 'fcm-1', status: 'sent' }] })

    const forged = await request('/v1/send', {
      method: 'POST',
      headers: await signed(`${WORKSPACE}.${'x'.repeat(43)}`, body),
      body,
    })
    expect(forged.status).toBe(401)
    expect(await forged.json()).toEqual({ error: 'unauthorized', reason: 'bad_signature' })

    const issued = `${WORKSPACE}.${await new KeyDeriver(MASTER).secretFor(WORKSPACE)}`
    const derived = await request('/v1/send', { method: 'POST', headers: await signed(issued, body), body })
    expect(derived.status).toBe(200)
    await Promise.all(background)
    expect(calls).toContain('http://control.mock/api/relay/denylist')
    expect(calls).toContain('http://control.mock/api/relay/usage')
  })

  it('answer 413 for a body over 256 KB', async () => {
    const { request } = await setup()
    const body = JSON.stringify({ messages: [], pad: 'x'.repeat(300 * 1024) })
    const response = await request('/v1/send', { method: 'POST', headers: await signed(KEY, body), body })
    expect(response.status).toBe(413)
  })
})
