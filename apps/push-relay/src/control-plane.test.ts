import { describe, expect, it } from 'vitest'
import { ControlPlane, DENYLIST_TTL_MS, monthOf, type DenylistCache } from './control-plane.ts'
import { KeyDeriver } from './keys.ts'

// A test value, not a real secret; the token is what the control plane derives from it (keys.test.ts).
const MASTER = 'relay-master-secret-for-tests-0123456789abcdef'
const TOKEN = 'dJ7reXaUwb0C29IbL_tYirS52gvhZYN2ECP13iDgq3Q'
const REVOKED = 'rkw_revokedrevokedrevo'.padEnd(24, 'k')
const OVER = 'rks_overoveroveroverov'.padEnd(24, 'e')
const FINE = 'rks_finefinefinefinefi'.padEnd(24, 'n')

type Call = { method: string; path: string; auth: string | null; body: unknown }

function mockControlPlane() {
  const calls: Call[] = []
  const state = {
    down: false,
    usageStatus: 200,
    entries: [
      { id: REVOKED, reason: 'revoked', until: null },
      { id: OVER, reason: 'quota', until: '2027-01-01T00:00:00.000Z' },
    ] as { id: string; reason: string; until: string | null }[],
  }
  const fetch = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input)
    const headers = new Headers(init.headers)
    const body = init.body ? JSON.parse(String(init.body)) : null
    calls.push({ method: init.method ?? 'GET', path: url.pathname, auth: headers.get('authorization'), body })
    if (state.down) throw new TypeError('fetch failed')
    if (headers.get('authorization') !== `Bearer ${TOKEN}`) return new Response('Not found', { status: 404 })
    const now = new Date().toISOString()
    if (url.pathname === '/api/relay/denylist') return Response.json({ generatedAt: now, entries: state.entries })
    if (url.pathname === '/api/relay/usage') {
      if (state.usageStatus !== 200) return new Response('nope', { status: state.usageStatus })
      return Response.json({ recorded: 1, overAllowance: [], generatedAt: now, entries: state.entries })
    }
    return new Response('Not found', { status: 404 })
  }) as typeof globalThis.fetch
  return { fetch, calls, state }
}

function memoryCache(): DenylistCache & { size: () => number } {
  const store = new Map<string, string>()
  const headers = new Map<string, Headers>()
  return {
    async match(request) {
      const body = store.get(request.url)
      return body === undefined ? undefined : new Response(body, { headers: headers.get(request.url) })
    },
    async put(request, response) {
      headers.set(request.url, new Headers(response.headers))
      store.set(request.url, await response.text())
    },
    size: () => store.size,
  }
}

function setup(cache?: DenylistCache) {
  const mock = mockControlPlane()
  const logs: { message: string; [key: string]: unknown }[] = []
  let clock = Date.UTC(2026, 11, 10, 12)
  const deferred: Promise<unknown>[] = []
  const plane = new ControlPlane({
    url: 'https://tenzi.example.com/',
    keys: new KeyDeriver(MASTER),
    fetch: mock.fetch,
    now: () => clock,
    log: (message, fields) => logs.push({ message, ...fields }),
    cache,
  })
  const check = (id: string) => plane.check(id, (p) => deferred.push(p))
  const settle = () => Promise.all(deferred.splice(0))
  return { plane, check, settle, logs, ...mock, tick: (ms: number) => (clock += ms), now: () => clock }
}

describe('denylist', () => {
  it('is fetched with the service token, then used for a minute', async () => {
    const { check, calls, tick, settle } = setup()
    expect(await check(REVOKED)).toEqual({ reason: 'revoked', until: null })
    expect(await check(OVER)).toEqual({ reason: 'quota', until: Date.UTC(2027, 0, 1) })
    expect(await check(FINE)).toBeNull()
    expect(calls).toEqual([{ method: 'GET', path: '/api/relay/denylist', auth: `Bearer ${TOKEN}`, body: null }])
    tick(DENYLIST_TTL_MS - 1)
    await check(FINE)
    expect(calls).toHaveLength(1)
    tick(1)
    await check(FINE)
    await settle()
    expect(calls).toHaveLength(2)
  })

  it('refreshes in the background once it has a list, so a revoked key is refused within about a minute', async () => {
    const { check, state, tick, settle } = setup()
    expect(await check(FINE)).toBeNull()
    state.entries.push({ id: FINE, reason: 'revoked', until: null })
    tick(DENYLIST_TTL_MS)
    // This request uses the list it has, and starts the refresh.
    expect(await check(FINE)).toBeNull()
    await settle()
    expect(await check(FINE)).toEqual({ reason: 'revoked', until: null })
  })

  it('stops applying a quota entry once its date passes', async () => {
    const { check, tick, now } = setup()
    expect(await check(OVER)).not.toBeNull()
    tick(Date.UTC(2027, 0, 1) - now())
    // Same list (not refreshed yet): the entry's date has come.
    expect(await check(OVER)).toBeNull()
  })

  it('keeps the last list when the control plane is down, logs it, and tries again later', async () => {
    const { check, state, calls, logs, tick, settle } = setup()
    expect(await check(REVOKED)).not.toBeNull()
    state.down = true
    tick(DENYLIST_TTL_MS)
    await check(REVOKED)
    await settle()
    expect(await check(REVOKED)).toEqual({ reason: 'revoked', until: null })
    expect(logs.at(-1)).toMatchObject({ message: 'could not fetch the denylist', keeping: 2 })
    const tries = calls.length
    tick(5_000)
    await check(REVOKED)
    expect(calls).toHaveLength(tries)
    tick(15_000)
    state.down = false
    await check(REVOKED)
    await settle()
    expect(calls).toHaveLength(tries + 1)
  })

  it('fails open when there has never been a list', async () => {
    const { check, state, logs } = setup()
    state.down = true
    expect(await check(REVOKED)).toBeNull()
    expect(logs[0]).toMatchObject({ message: 'could not fetch the denylist' })
  })

  it('treats a wrong service token (404) as a failed fetch', async () => {
    const mock = mockControlPlane()
    const logs: string[] = []
    const plane = new ControlPlane({
      url: 'https://tenzi.example.com',
      keys: new KeyDeriver(`${MASTER}-wrong`),
      fetch: mock.fetch,
      now: Date.now,
      log: (message, fields) => logs.push(`${message} ${JSON.stringify(fields)}`),
    })
    expect(await plane.check(REVOKED, () => {})).toBeNull()
    expect(logs[0]).toContain('404')
  })

  it('is shared through the Cache API between instances', async () => {
    const cache = memoryCache()
    const first = setup(cache)
    await first.check(FINE)
    expect(cache.size()).toBe(1)
    const second = setup(cache)
    expect(await second.check(REVOKED)).toEqual({ reason: 'revoked', until: null })
    expect(second.calls).toHaveLength(0)
    // A cached list older than a minute isn't used.
    const third = setup(cache)
    third.tick(DENYLIST_TTL_MS)
    await third.check(FINE)
    expect(third.calls).toHaveLength(1)
  })
})

describe('usage reports', () => {
  it('send the pushes per issued key since the last report, then reset, at most once a minute', async () => {
    const { plane, calls, tick, now } = setup()
    plane.count(FINE, 3)
    plane.count(FINE, 2)
    plane.count(REVOKED, 1)
    plane.count('rk_acme', 7)
    plane.count(OVER, 0)
    expect(plane.reportDue()).toBe(true)
    await plane.report()
    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/api/relay/usage',
        auth: `Bearer ${TOKEN}`,
        body: { month: monthOf(now()), counts: { [FINE]: 5, [REVOKED]: 1 } },
      },
    ])
    expect(plane.reportDue()).toBe(false)
    plane.count(FINE, 1)
    expect(plane.reportDue()).toBe(false)
    tick(60_000)
    expect(plane.reportDue()).toBe(true)
    await plane.report()
    expect(calls[1]!.body).toEqual({ month: '2026-12', counts: { [FINE]: 1 } })
    // Nothing counted, nothing sent.
    tick(60_000)
    expect(plane.reportDue()).toBe(false)
    await plane.report()
    expect(calls).toHaveLength(2)
  })

  it("use the answer's entries as the new denylist", async () => {
    const { plane, check, state, calls } = setup()
    expect(await check(FINE)).toBeNull()
    state.entries.push({ id: FINE, reason: 'quota', until: '2027-01-01T00:00:00.000Z' })
    plane.count(FINE, 1)
    await plane.report()
    expect(await check(FINE)).toEqual({ reason: 'quota', until: Date.UTC(2027, 0, 1) })
    expect(calls.map((c) => c.path)).toEqual(['/api/relay/denylist', '/api/relay/usage'])
  })

  it('count each month apart', async () => {
    const { plane, calls, tick, now } = setup()
    tick(Date.UTC(2026, 11, 31, 23, 59, 30) - now())
    plane.count(FINE, 2)
    tick(60_000)
    plane.count(FINE, 3)
    await plane.report()
    expect(calls.map((c) => c.body)).toEqual([
      { month: '2026-12', counts: { [FINE]: 2 } },
      { month: '2027-01', counts: { [FINE]: 3 } },
    ])
  })

  it('send at most 5,000 keys per report', async () => {
    const { plane, calls } = setup()
    const base32 = (n: number) =>
      [...n.toString(32).padStart(20, '0')].map((d) => 'abcdefghijklmnopqrstuvwxyz234567'[parseInt(d, 32)]).join('')
    for (let i = 0; i < 5001; i++) plane.count(`rks_${base32(i)}`, 1)
    await plane.report()
    expect(calls.map((c) => Object.keys((c.body as { counts: object }).counts).length)).toEqual([5000, 1])
  })

  it('keep the counts for the next report when the control plane is down or failing; drop refused ones', async () => {
    const { plane, state, calls, tick } = setup()
    state.down = true
    plane.count(FINE, 4)
    await plane.report()
    state.down = false
    state.usageStatus = 503
    tick(60_000)
    plane.count(FINE, 1)
    await plane.report()
    state.usageStatus = 200
    tick(60_000)
    await plane.report()
    expect(calls.at(-1)!.body).toEqual({ month: '2026-12', counts: { [FINE]: 5 } })
    state.usageStatus = 400
    tick(60_000)
    plane.count(FINE, 2)
    await plane.report()
    expect(plane.reportDue()).toBe(false)
    tick(60_000)
    expect(plane.reportDue()).toBe(false)
  })
})
