/**
 * Relay keys the Tenzi control plane issues. Their secret is derived from the key id and a secret the control plane
 * shares with the relay (RELAY_KEY_SECRET, the control plane's TENZI_RELAY_KEY_SECRET), so the relay checks any of them
 * without a lookup:
 *
 *   id      rkw_ (a hosted workspace) or rks_ (a self-hosted server) + 20 characters a-z2-7
 *   secret  base64url(HMAC-SHA256(RELAY_KEY_SECRET, "tenzi-relay-key:v1:<id>")), 43 characters
 *
 * The relay's calls to the control plane (denylist, usage) carry a service token derived the same way:
 * base64url(HMAC-SHA256(RELAY_KEY_SECRET, "tenzi-relay-service:v1")).
 */

/** Ids of keys the control plane issues. Keys listed in RELAY_KEYS use other ids (`rk_acme`). */
export const DERIVED_KEY_ID = /^rk[ws]_[a-z2-7]{20}$/

/** The control plane refuses shorter secrets; so does the relay. */
export const MIN_SECRET_LENGTH = 32

export type KeyKind = 'workspace' | 'self_hosted' | 'static'

/** What kind of key an id names: a hosted workspace's, a self-hosted server's, or one listed in RELAY_KEYS. */
export function keyKind(id: string): KeyKind {
  if (!DERIVED_KEY_ID.test(id)) return 'static'
  return id.startsWith('rkw_') ? 'workspace' : 'self_hosted'
}

function base64url(bytes: Uint8Array) {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Derives secrets and the service token from RELAY_KEY_SECRET. The HMAC key is imported once. */
export class KeyDeriver {
  private key: Promise<CryptoKey> | null = null
  private token: Promise<string> | null = null
  private readonly secrets = new Map<string, string>()
  private readonly master: string

  constructor(master: string) {
    this.master = master
  }

  private async hmac(text: string) {
    this.key ??= crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(this.master),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', await this.key, new TextEncoder().encode(text))))
  }

  /** The secret half of key `id`. */
  async secretFor(id: string) {
    let secret = this.secrets.get(id)
    if (!secret) {
      secret = await this.hmac(`tenzi-relay-key:v1:${id}`)
      if (this.secrets.size >= 5000) this.secrets.clear()
      this.secrets.set(id, secret)
    }
    return secret
  }

  /** The bearer token for the control plane's GET /api/relay/denylist and POST /api/relay/usage. */
  serviceToken() {
    this.token ??= this.hmac('tenzi-relay-service:v1')
    return this.token
  }
}
