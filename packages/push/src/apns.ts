/**
 * Apple Push Notification service with a token-based key (.p8, ES256). APNs speaks only HTTP/2: Node's fetch (undici)
 * negotiates it when `allowH2` is set, and Cloudflare's network upgrades a deployed Worker's requests; `wrangler dev`
 * (workerd) can't reach APNs. Pass your own `fetch` for anything else, e.g. the relay's Node server (node:http2).
 */
import { importPrivateKey, signJwt } from './jwt.ts'
import type { PushContent, SendResult } from './types.ts'

export interface ApnsKey {
  /** The key's ID (10 characters, from developer.apple.com > Keys). */
  keyId: string
  /** The team ID (10 characters). */
  teamId: string
  /** The .p8 file's contents. */
  privateKey: string
}

export const APNS_PRODUCTION = 'https://api.push.apple.com'
export const APNS_SANDBOX = 'https://api.sandbox.push.apple.com'

/** The provider token. Apple wants it renewed at least hourly and no more than every 20 minutes. */
export async function apnsJwt(key: ApnsKey, now = Date.now()) {
  const signing = await importPrivateKey(key.privateKey, 'ES256')
  return signJwt({ kid: key.keyId }, { iss: key.teamId, iat: Math.floor(now / 1000) }, signing, 'ES256')
}

export function apnsPayload(content: PushContent) {
  return {
    aps: {
      alert: { title: content.title, ...(content.body && { body: content.body }) },
      sound: 'default',
      ...(content.tag && { 'thread-id': content.tag.slice(0, 64) }),
    },
    ...(content.link && { link: content.link }),
    ...(content.server && { server: content.server }),
  }
}

export interface ApnsOptions {
  /** The app's bundle ID (`apns-topic`). */
  topic: string
  baseUrl?: string
  fetch?: typeof fetch
}

const TOKEN_REUSE_MS = 40 * 60_000

export class ApnsClient {
  private readonly key: ApnsKey
  private readonly options: Required<ApnsOptions>
  private token: { value: string; at: number } | null = null

  constructor(key: ApnsKey, options: ApnsOptions) {
    this.key = key
    this.options = { baseUrl: APNS_PRODUCTION, fetch: (input, init) => fetch(input, init), ...options }
  }

  async providerToken() {
    if (!this.token || Date.now() - this.token.at > TOKEN_REUSE_MS)
      this.token = { value: await apnsJwt(this.key), at: Date.now() }
    return this.token.value
  }

  async send(token: string, content: PushContent, options: { ttlSeconds?: number } = {}): Promise<SendResult> {
    if (!/^[0-9a-fA-F]{32,200}$/.test(token)) return { status: 'invalid', error: 'BadDeviceToken' }
    let response: Response
    try {
      response = await this.options.fetch(`${this.options.baseUrl.replace(/\/$/, '')}/3/device/${token}`, {
        method: 'POST',
        headers: {
          authorization: `bearer ${await this.providerToken()}`,
          'apns-topic': this.options.topic,
          'apns-push-type': 'alert',
          'apns-priority': '10',
          'apns-expiration': String(Math.floor(Date.now() / 1000) + (options.ttlSeconds ?? 86_400)),
          ...(content.tag && { 'apns-collapse-id': content.tag.slice(0, 64) }),
          'content-type': 'application/json',
        },
        body: JSON.stringify(apnsPayload(content)),
      })
    } catch (error) {
      return { status: 'failed', retryable: true, error: error instanceof Error ? error.message : String(error) }
    }
    if (response.ok) return { status: 'sent' }
    const reason =
      ((await response.json().catch(() => null)) as { reason?: string } | null)?.reason ?? String(response.status)
    if (
      response.status === 410 ||
      reason === 'BadDeviceToken' ||
      reason === 'Unregistered' ||
      reason === 'DeviceTokenNotForTopic'
    )
      return { status: 'invalid', error: reason }
    if (reason === 'ExpiredProviderToken' || reason === 'InvalidProviderToken') this.token = null
    return {
      status: 'failed',
      retryable: response.status === 429 || response.status >= 500 || reason === 'ExpiredProviderToken',
      error: reason,
    }
  }
}
