import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  base32Decode,
  base32Encode,
  challengeStamp,
  hashRecoveryCode,
  hotp,
  looksLikeRecoveryCode,
  newRecoveryCodes,
  normalizeRecoveryCode,
  otpauthUri,
  readChallenge,
  signChallenge,
  totp,
  totpStep,
  verifyTotp,
} from '../server/utils/two-factor-crypto.ts'

const RFC_SECRET = new TextEncoder().encode('12345678901234567890')

test('HOTP matches the RFC 4226 test values', async () => {
  const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489']
  for (const [counter, value] of expected.entries()) assert.equal(await hotp(RFC_SECRET, counter), value)
})

test('TOTP (SHA-1) matches the RFC 6238 test values', async () => {
  const vectors: [number, string][] = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ]
  for (const [seconds, value] of vectors) assert.equal(await totp(RFC_SECRET, seconds * 1000, 8), value)
})

test('base32 round-trips and reads what people type', () => {
  assert.equal(base32Encode(RFC_SECRET), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
  assert.deepEqual(base32Decode('gezd gnbv gy3t qojq gezd gnbv gy3t qojq'), RFC_SECRET)
  const random = crypto.getRandomValues(new Uint8Array(20))
  assert.deepEqual(base32Decode(base32Encode(random)), random)
  assert.throws(() => base32Decode('not base32!'))
})

test('a code is accepted within one step either side, and only once', async () => {
  const now = 1_700_000_000_000
  const step = totpStep(now)
  const code = await hotp(RFC_SECRET, step)
  assert.equal(await verifyTotp(RFC_SECRET, code, { now }), step)
  assert.equal(await verifyTotp(RFC_SECRET, code.slice(0, 3) + ' ' + code.slice(3), { now }), step)
  assert.equal(await verifyTotp(RFC_SECRET, code, { now: now + 30_000 }), step)
  assert.equal(await verifyTotp(RFC_SECRET, code, { now: now - 30_000 }), step)
  assert.equal(await verifyTotp(RFC_SECRET, code, { now: now + 61_000 }), null)
  // Already used: the same step and earlier ones are refused.
  assert.equal(await verifyTotp(RFC_SECRET, code, { now, lastStep: step }), null)
  const next = await hotp(RFC_SECRET, step + 1)
  assert.equal(await verifyTotp(RFC_SECRET, next, { now, lastStep: step }), step + 1)
  assert.equal(await verifyTotp(RFC_SECRET, '12345', { now }), null)
  assert.equal(await verifyTotp(RFC_SECRET, 'abcdef', { now }), null)
})

test('the otpauth link carries the secret, issuer and account', () => {
  const uri = new URL(otpauthUri({ secret: 'GEZDGNBV', issuer: 'Acme: Support', account: 'jane@example.com' }))
  assert.equal(uri.protocol, 'otpauth:')
  assert.equal(uri.host, 'totp')
  assert.equal(decodeURIComponent(uri.pathname), '/Acme Support:jane@example.com')
  assert.equal(uri.searchParams.get('secret'), 'GEZDGNBV')
  assert.equal(uri.searchParams.get('issuer'), 'Acme Support')
  assert.equal(uri.searchParams.get('digits'), '6')
  assert.equal(uri.searchParams.get('period'), '30')
})

test('recovery codes are distinct, readable and hashed per account', async () => {
  const codes = newRecoveryCodes()
  assert.equal(codes.length, 10)
  assert.equal(new Set(codes).size, 10)
  for (const code of codes) {
    assert.match(code, /^[0-9a-hjkmnp-tv-z]{5}-[0-9a-hjkmnp-tv-z]{5}$/)
    assert.ok(looksLikeRecoveryCode(code))
  }
  assert.ok(!looksLikeRecoveryCode('123456'))
  assert.equal(normalizeRecoveryCode(' 7K2QD-M9XWE '), '7k2qdm9xwe')
  assert.equal(normalizeRecoveryCode('o1l1i'), '01111')

  const key = crypto.getRandomValues(new Uint8Array(32))
  const hash = await hashRecoveryCode(codes[0]!, 'user_a', key)
  assert.match(hash, /^[0-9a-f]{64}$/)
  assert.ok(!hash.includes(normalizeRecoveryCode(codes[0]!)))
  assert.equal(await hashRecoveryCode(codes[0]!.toUpperCase().replace('-', ' '), 'user_a', key), hash)
  assert.notEqual(await hashRecoveryCode(codes[0]!, 'user_b', key), hash)
  assert.notEqual(await hashRecoveryCode(codes[0]!, 'user_a', crypto.getRandomValues(new Uint8Array(32))), hash)
})

test('the sign-in challenge is signed, expires and can’t be altered', async () => {
  const key = crypto.getRandomValues(new Uint8Array(32))
  const now = Date.now()
  const payload = { sub: 'user_a', stamp: 'abc', via: 'password' as const, exp: now + 60_000 }
  const token = await signChallenge(payload, key)
  assert.deepEqual(await readChallenge(token, key, now), payload)
  assert.equal(await readChallenge(token, key, now + 60_000), null, 'expired')
  assert.equal(await readChallenge(token, crypto.getRandomValues(new Uint8Array(32)), now), null, 'other key')
  const [body, signature] = token.split('.')
  const forged = Buffer.from(JSON.stringify({ ...payload, sub: 'user_b' })).toString('base64url')
  assert.equal(await readChallenge(`${forged}.${signature}`, key, now), null, 'altered payload')
  assert.equal(await readChallenge(`${body}.${signature}x`, key, now), null, 'altered signature')
  assert.equal(await readChallenge(`${body}`, key, now), null)
  assert.equal(await readChallenge(`${token}.x`, key, now), null)
})

test('the challenge stamp changes with the password and the two-factor state', async () => {
  const key = crypto.getRandomValues(new Uint8Array(32))
  const user = { id: 'user_a', passwordHash: 'hash-1', twoFactorAt: new Date(1_700_000_000_000) }
  const stamp = await challengeStamp(user, key)
  assert.equal(await challengeStamp({ ...user }, key), stamp)
  assert.notEqual(await challengeStamp({ ...user, passwordHash: 'hash-2' }, key), stamp)
  assert.notEqual(await challengeStamp({ ...user, twoFactorAt: new Date(1_700_000_000_001) }, key), stamp)
})
