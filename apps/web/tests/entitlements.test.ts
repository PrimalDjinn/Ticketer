import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  ENTITLEMENTS_GRACE_SECONDS,
  ENTITLEMENTS_TYP,
  OWNER_BOOTSTRAP_TYP,
  UNVERIFIED_LIMITS,
  base64UrlEncode,
  entitlementFeature,
  importControlPlaneKeys,
  managedBlobKey,
  planLimitExceeded,
  planLimitMessage,
  resolveEntitlements,
  selfHostedEntitlements,
  verifyControlPlaneJws,
  verifyOwnerBootstrapToken,
} from '../shared/utils/entitlements.ts'

// A key pair made for the test run: nothing secret is stored in the repository.
const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
const other = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
const rawPublic = base64UrlEncode(await crypto.subtle.exportKey('raw', pair.publicKey))
const spki = Buffer.from(await crypto.subtle.exportKey('spki', pair.publicKey)).toString('base64')
const pem = `-----BEGIN PUBLIC KEY-----\n${spki.match(/.{1,64}/g)!.join('\n')}\n-----END PUBLIC KEY-----`

const enc = (value: unknown) => base64UrlEncode(new TextEncoder().encode(JSON.stringify(value)))
async function sign(payload: unknown, opts: { typ?: string; alg?: string; key?: CryptoKey } = {}) {
  const head = enc({ alg: opts.alg ?? 'EdDSA', typ: opts.typ ?? ENTITLEMENTS_TYP })
  const body = enc(payload)
  const sig = await crypto.subtle.sign(
    { name: 'Ed25519' },
    opts.key ?? pair.privateKey,
    new TextEncoder().encode(`${head}.${body}`),
  )
  return `${head}.${body}.${base64UrlEncode(sig)}`
}

const now = Math.floor(Date.now() / 1000)
const tiny = {
  workspaceId: 'ws_test1',
  plan: { id: 'tiny', name: 'Tiny' },
  limits: { seats: 2, monitors: 1, monitorMinIntervalSec: 300, aiCreditsPerMonth: 10, storageBytes: 1000 },
  features: { customDomain: false, byoAiKey: true },
  iat: now - 60,
  exp: now + 3600,
}

test('imports keys as raw base64url, PEM, or several for rotation', async () => {
  assert.equal((await importControlPlaneKeys(rawPublic)).length, 1)
  assert.equal((await importControlPlaneKeys(pem)).length, 1)
  assert.equal((await importControlPlaneKeys(pem.replace(/\n/g, '\\n'))).length, 1, 'literal \\n in env values')
  const otherRaw = base64UrlEncode(await crypto.subtle.exportKey('raw', other.publicKey))
  assert.equal((await importControlPlaneKeys(`${otherRaw}, ${pem}`)).length, 2)
  await assert.rejects(importControlPlaneKeys('abcd'))
})

test('verifies EdDSA signatures and rejects tampering, other keys, other typ and alg', async () => {
  const keys = await importControlPlaneKeys(rawPublic)
  const token = await sign(tiny)
  assert.deepEqual(await verifyControlPlaneJws(token, keys, ENTITLEMENTS_TYP), { ok: true, payload: tiny })

  const [h, , s] = token.split('.')
  const tampered = `${h}.${enc({ ...tiny, limits: { seats: 1000 } })}.${s}`
  assert.equal((await verifyControlPlaneJws(tampered, keys, ENTITLEMENTS_TYP)).ok, false)
  assert.equal(
    (await verifyControlPlaneJws(await sign(tiny, { key: other.privateKey }), keys, ENTITLEMENTS_TYP)).ok,
    false,
  )
  assert.equal(
    (await verifyControlPlaneJws(await sign(tiny, { typ: OWNER_BOOTSTRAP_TYP }), keys, ENTITLEMENTS_TYP)).ok,
    false,
    'typ separates documents',
  )
  assert.equal((await verifyControlPlaneJws(await sign(tiny, { alg: 'none' }), keys, ENTITLEMENTS_TYP)).ok, false)
  assert.equal((await verifyControlPlaneJws('not.a-token', keys, ENTITLEMENTS_TYP)).ok, false)
  assert.equal((await verifyControlPlaneJws(token, [], ENTITLEMENTS_TYP)).ok, false)
})

test('self-hosted: no limits and every feature on, whatever is configured', async () => {
  const ent = await resolveEntitlements({
    managed: false,
    document: await sign(tiny),
    publicKeys: rawPublic,
    workspaceId: 'ws_test1',
  })
  assert.equal(ent, selfHostedEntitlements)
  for (const value of Object.values(ent.limits)) assert.equal(value, null)
  assert.equal(entitlementFeature(ent, 'byoAiKey'), true)
  assert.equal(entitlementFeature(ent, 'anythingAtAll'), true)
  assert.equal(planLimitExceeded(ent, 'seats', 1_000_000, 1), null)
})

test('managed: a valid document sets the plan; absent limits are unlimited', async () => {
  const ent = await resolveEntitlements({
    managed: true,
    document: await sign(tiny),
    publicKeys: rawPublic,
    workspaceId: 'ws_test1',
  })
  assert.equal(ent.status, 'active')
  assert.equal(ent.problem, null)
  assert.equal(ent.plan.name, 'Tiny')
  assert.equal(ent.limits.seats, 2)
  assert.equal(ent.limits.aiCredits, 10)
  assert.equal(ent.limits.viewers, null)
  assert.equal(ent.monitorMinIntervalSec, 300)
  assert.equal(entitlementFeature(ent, 'byoAiKey'), true)
  assert.equal(entitlementFeature(ent, 'customDomain'), false)
  assert.equal(entitlementFeature(ent, 'unknownFlag'), false)
})

test('managed: expired documents get a grace period, then the unverified limits', async () => {
  const graced = await resolveEntitlements({
    managed: true,
    document: await sign({ ...tiny, iat: now - 7200, exp: now - 3600 }),
    publicKeys: rawPublic,
    workspaceId: 'ws_test1',
  })
  assert.equal(graced.status, 'grace')
  assert.equal(graced.limits.seats, 2)
  assert.ok(graced.problem)

  const stale = await resolveEntitlements({
    managed: true,
    document: await sign({
      ...tiny,
      iat: now - ENTITLEMENTS_GRACE_SECONDS - 7200,
      exp: now - ENTITLEMENTS_GRACE_SECONDS - 60,
    }),
    publicKeys: rawPublic,
    workspaceId: 'ws_test1',
  })
  assert.equal(stale.status, 'unverified')
  assert.equal(stale.limits.seats, UNVERIFIED_LIMITS.seats)
})

test('managed: missing, forged, foreign or malformed documents fall back to the unverified limits', async () => {
  const cases = [
    { document: '', why: 'missing' },
    { document: await sign(tiny, { key: other.privateKey }), why: 'forged' },
    { document: await sign({ ...tiny, workspaceId: 'ws_other' }), why: 'another workspace' },
    { document: await sign({ ...tiny, plan: undefined }), why: 'malformed' },
    { document: await sign({ ...tiny, iat: now + 3600 }), why: 'issued in the future' },
  ]
  for (const { document, why } of cases) {
    const ent = await resolveEntitlements({ managed: true, document, publicKeys: rawPublic, workspaceId: 'ws_test1' })
    assert.equal(ent.status, 'unverified', why)
    assert.ok(ent.problem, why)
    assert.equal(ent.limits.monitors, UNVERIFIED_LIMITS.monitors, why)
    assert.equal(entitlementFeature(ent, 'byoAiKey'), false, why)
  }
  const noKey = await resolveEntitlements({
    managed: true,
    document: await sign(tiny),
    publicKeys: '',
    workspaceId: 'ws_test1',
  })
  assert.equal(noKey.status, 'unverified')
})

test('limit checks', async () => {
  const ent = await resolveEntitlements({
    managed: true,
    document: await sign(tiny),
    publicKeys: rawPublic,
    workspaceId: 'ws_test1',
  })
  assert.equal(planLimitExceeded(ent, 'seats', 0), null)
  assert.equal(planLimitExceeded(ent, 'seats', 1), null)
  const over = planLimitExceeded(ent, 'seats', 2)
  assert.deepEqual(over, { code: 'plan_limit', limit: 'seats', plan: 'Tiny', max: 2, current: 2 })
  assert.match(planLimitMessage(over!), /Tiny plan includes 2 seats/)
  assert.equal(planLimitExceeded(ent, 'storageBytes', 400, 600), null)
  assert.equal(planLimitExceeded(ent, 'storageBytes', 400, 601)?.limit, 'storageBytes')
  assert.equal(planLimitExceeded(ent, 'viewers', 10_000), null, 'no limit set')
  assert.equal(planLimitExceeded(ent, 'seats', 50, 0), null, 'adding nothing is never refused')
})

test('owner bootstrap tokens', async () => {
  const claims = {
    workspaceId: 'ws_test1',
    jti: 'jti_0123456789abcdef',
    email: 'Jane@Example.com',
    iat: now,
    exp: now + 600,
  }
  const good = await verifyOwnerBootstrapToken(await sign(claims, { typ: OWNER_BOOTSTRAP_TYP }), {
    publicKeys: rawPublic,
    workspaceId: 'ws_test1',
  })
  assert.equal(good.ok, true)
  assert.equal(good.ok && good.payload.email, 'jane@example.com')
  const refused = async (payload: unknown, typ = OWNER_BOOTSTRAP_TYP) =>
    (await verifyOwnerBootstrapToken(await sign(payload, { typ }), { publicKeys: rawPublic, workspaceId: 'ws_test1' }))
      .ok
  assert.equal(await refused(claims, ENTITLEMENTS_TYP), false, 'an entitlements document is not an owner token')
  assert.equal(await refused({ ...claims, workspaceId: 'ws_other' }), false)
  assert.equal(await refused({ ...claims, iat: now - 1200, exp: now - 1 }), false, 'expired')
  assert.equal(await refused({ ...claims, exp: now + 3600 }), false, 'lives too long')
  assert.equal(await refused({ ...claims, jti: 'short' }), false)
})

test('blob prefix', () => {
  assert.equal(managedBlobKey(null, 'tickets/abc/file.png'), 'tickets/abc/file.png', 'self-hosted: unchanged')
  assert.equal(managedBlobKey('ws_test1', 'tickets/abc/file.png'), 'ws_test1/tickets/abc/file.png')
  assert.equal(managedBlobKey('ws_test1', '/avatars/x.png'), 'ws_test1/avatars/x.png')
  assert.equal(managedBlobKey('ws_test1', 'ws_test1/avatars/x.png'), 'ws_test1/avatars/x.png', 'never twice')
  assert.throws(() => managedBlobKey('../etc', 'a'))
  assert.throws(() => managedBlobKey('ws/1', 'a'))
})
