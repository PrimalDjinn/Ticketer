import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addressKey, normaliseIp, parseTrustProxy, pickClientIp, retryAfterText } from '../shared/utils/client-ip.ts'

test('reads NUXT_TRUST_PROXY values', () => {
  assert.deepEqual(parseTrustProxy(''), { mode: 'none' })
  assert.deepEqual(parseTrustProxy(undefined), { mode: 'none' })
  assert.deepEqual(parseTrustProxy(false), { mode: 'none' })
  assert.deepEqual(parseTrustProxy('false'), { mode: 'none' })
  assert.deepEqual(parseTrustProxy(0), { mode: 'none' })
  assert.deepEqual(parseTrustProxy('nonsense'), { mode: 'none' })
  assert.deepEqual(parseTrustProxy(true), { mode: 'hops', hops: 1 })
  assert.deepEqual(parseTrustProxy('true'), { mode: 'hops', hops: 1 })
  assert.deepEqual(parseTrustProxy(2), { mode: 'hops', hops: 2 })
  assert.deepEqual(parseTrustProxy(' 2 '), { mode: 'hops', hops: 2 })
  assert.deepEqual(parseTrustProxy('Cloudflare'), { mode: 'cloudflare' })
})

test('ignores forwarding headers unless trusted', () => {
  const sources = { socket: '10.0.0.5', forwardedFor: '1.2.3.4', cfConnectingIp: '5.6.7.8' }
  assert.equal(pickClientIp({ ...sources, cloudflare: false, trust: { mode: 'none' } }), '10.0.0.5')
  assert.equal(pickClientIp({ ...sources, cloudflare: false, trust: { mode: 'hops', hops: 1 } }), '1.2.3.4')
  assert.equal(pickClientIp({ ...sources, cloudflare: false, trust: { mode: 'cloudflare' } }), '5.6.7.8')
  // On Workers, CF-Connecting-IP whatever the setting.
  assert.equal(pickClientIp({ ...sources, cloudflare: true, trust: { mode: 'none' } }), '5.6.7.8')
})

test('takes the entry the trusted proxies added, not what the client sent', () => {
  const base = { cloudflare: false, socket: '172.18.0.2' }
  // The client forged 9.9.9.9; one proxy appended the real address.
  assert.equal(pickClientIp({ ...base, trust: { mode: 'hops', hops: 1 }, forwardedFor: '9.9.9.9, 203.0.113.7' }), '203.0.113.7')
  // Two proxies: Cloudflare appended the client, nginx appended Cloudflare.
  assert.equal(pickClientIp({ ...base, trust: { mode: 'hops', hops: 2 }, forwardedFor: '9.9.9.9, 203.0.113.7, 162.158.1.1' }), '203.0.113.7')
  // Fewer entries than proxies, or none: the connecting address.
  assert.equal(pickClientIp({ ...base, trust: { mode: 'hops', hops: 2 }, forwardedFor: '203.0.113.7' }), '172.18.0.2')
  assert.equal(pickClientIp({ ...base, trust: { mode: 'hops', hops: 1 }, forwardedFor: null }), '172.18.0.2')
  assert.equal(pickClientIp({ ...base, trust: { mode: 'hops', hops: 1 }, forwardedFor: 'garbage' }), '172.18.0.2')
})

test('normalises addresses', () => {
  assert.equal(normaliseIp(' 1.2.3.4 '), '1.2.3.4')
  assert.equal(normaliseIp('::ffff:1.2.3.4'), '1.2.3.4')
  assert.equal(normaliseIp('1.2.3.4:5678'), '1.2.3.4')
  assert.equal(normaliseIp('[2001:DB8::1]:443'), '2001:db8::1')
  assert.equal(normaliseIp('unknown'), null)
  assert.equal(normaliseIp(''), null)
  assert.equal(normaliseIp(null), null)
})

test('groups IPv6 addresses by /64', () => {
  assert.equal(addressKey('1.2.3.4'), '1.2.3.4')
  assert.equal(addressKey(null), 'unknown')
  assert.equal(addressKey('2001:db8:1:2:aaaa::1'), '2001:db8:1:2::/64')
  assert.equal(addressKey('2001:db8:1:2:bbbb:cccc:dddd:eeee'), '2001:db8:1:2::/64')
  assert.equal(addressKey('2001:db8::1'), '2001:db8:0:0::/64')
  assert.equal(addressKey('::1'), '0:0:0:0::/64')
  assert.equal(addressKey('2001:0db8:0001:0002::'), '2001:db8:1:2::/64')
})

test('says how long to wait', () => {
  assert.equal(retryAfterText(1), 'Try again in 1 minute.')
  assert.equal(retryAfterText(60), 'Try again in 1 minute.')
  assert.equal(retryAfterText(61), 'Try again in 2 minutes.')
  assert.equal(retryAfterText(900), 'Try again in 15 minutes.')
})
