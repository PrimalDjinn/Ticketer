import { describe, expect, it } from 'vitest'
import { parseRelayKey, signRelayRequest, verifyRelayRequest } from '@ticketer/push'
import { DERIVED_KEY_ID, KeyDeriver, keyKind } from './keys.ts'

/**
 * The Tenzi control plane's code, copied verbatim (shared/utils/jws.ts and server/utils/relay-keys.ts, without the
 * database parts): the reference the relay's derivation must match.
 */
const controlPlane = (() => {
  function base64UrlEncode(bytes: Uint8Array | ArrayBuffer): string {
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
    let binary = ''
    for (const b of view) binary += String.fromCharCode(b)
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  }

  async function hmac(secret: string, text: string) {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)))
  }

  /** The secret half of key `id`: base64url(HMAC-SHA256(master, "tenzi-relay-key:v1:<id>")), 43 characters. */
  async function relaySecretFor(master: string, id: string) {
    return base64UrlEncode(await hmac(master, `tenzi-relay-key:v1:${id}`))
  }

  /** The whole key, `<id>.<secret>`. */
  async function relayKeyFor(master: string, id: string) {
    return `${id}.${await relaySecretFor(master, id)}`
  }

  /** The relay's bearer token for the denylist and usage endpoints: base64url(HMAC(master, "tenzi-relay-service:v1")). */
  async function relayServiceToken(master: string) {
    return base64UrlEncode(await hmac(master, 'tenzi-relay-service:v1'))
  }

  const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567'

  /** `rkw_` (workspace) or `rks_` (self-hosted) + 20 random base32 characters (100 bits). */
  function newRelayKeyId(kind: 'workspace' | 'self_hosted') {
    const bytes = crypto.getRandomValues(new Uint8Array(20))
    return `${kind === 'workspace' ? 'rkw' : 'rks'}_${[...bytes].map((b) => ALPHABET[b & 31]).join('')}`
  }

  return { relaySecretFor, relayKeyFor, relayServiceToken, newRelayKeyId }
})()

// A test value, not a real secret.
const MASTER = 'relay-master-secret-for-tests-0123456789abcdef'

// Computed with the control plane's code above.
const VECTOR = {
  workspace: { id: 'rkw_abcdefghij234567klmn', secret: 'e22Uhz9FsVsPEiZ9Q2Ch9_C4lUkXTdAAzvMwg73W-pk' },
  selfHosted: { id: 'rks_zyxwvutsrq765432ponm', secret: 'Gp9sgwQxlB8il6StNadFV9qWW1zSKnt1NEoHmW9pFzM' },
  serviceToken: 'dJ7reXaUwb0C29IbL_tYirS52gvhZYN2ECP13iDgq3Q',
}

describe('derived relay keys', () => {
  it('match the fixed vector computed with the control plane', async () => {
    const keys = new KeyDeriver(MASTER)
    expect(await keys.secretFor(VECTOR.workspace.id)).toBe(VECTOR.workspace.secret)
    expect(await keys.secretFor(VECTOR.selfHosted.id)).toBe(VECTOR.selfHosted.secret)
    expect(await keys.serviceToken()).toBe(VECTOR.serviceToken)
    // The reference still gives the vector (it wasn't edited along with the relay).
    expect(await controlPlane.relaySecretFor(MASTER, VECTOR.workspace.id)).toBe(VECTOR.workspace.secret)
    expect(await controlPlane.relayServiceToken(MASTER)).toBe(VECTOR.serviceToken)
  })

  it('match the control plane for random ids of both kinds', async () => {
    const keys = new KeyDeriver(MASTER)
    for (const kind of ['workspace', 'self_hosted'] as const) {
      const id = controlPlane.newRelayKeyId(kind)
      expect(id).toMatch(DERIVED_KEY_ID)
      expect(keyKind(id)).toBe(kind)
      expect(`${id}.${await keys.secretFor(id)}`).toBe(await controlPlane.relayKeyFor(MASTER, id))
    }
    expect(await new KeyDeriver(`${MASTER}x`).secretFor(VECTOR.workspace.id)).not.toBe(VECTOR.workspace.secret)
  })

  it('tell issued ids from keys listed in RELAY_KEYS', () => {
    expect(keyKind('rk_acme')).toBe('static')
    expect(keyKind('rkw_ABCDEFGHIJ234567KLMN')).toBe('static')
    expect(keyKind('rks_abcdefghij0189klmnop')).toBe('static')
    expect(keyKind('rkw_abcdefghij234567klm')).toBe('static')
  })

  it("a server's request signed with an issued key verifies with the derived secret; a forged one doesn't", async () => {
    const key = parseRelayKey(await controlPlane.relayKeyFor(MASTER, VECTOR.selfHosted.id))
    const body = JSON.stringify({ messages: [{ provider: 'fcm', token: 't', title: 'Hi' }] })
    const derived = new Map([[key.id, await new KeyDeriver(MASTER).secretFor(key.id)]])
    const headers = new Headers(await signRelayRequest(key, body))
    expect(await verifyRelayRequest(derived, headers, body)).toEqual({ ok: true, keyId: key.id })
    const forged = new Headers(await signRelayRequest({ id: key.id, secret: 'A'.repeat(43) }, body))
    expect(await verifyRelayRequest(derived, forged, body)).toEqual({ ok: false, reason: 'bad_signature' })
  })
})
