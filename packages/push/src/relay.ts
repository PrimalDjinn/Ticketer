/**
 * The push relay protocol, between a Ticketer server and a relay (apps/push-relay) that holds the app publisher's FCM
 * and APNs credentials.
 *
 *   POST <relay>/v1/send
 *   x-relay-key: <key id>
 *   x-relay-timestamp: <unix seconds>
 *   x-relay-signature: base64url(HMAC-SHA256(secret, "<timestamp>.<body>"))
 *   { "messages": [{ "provider": "fcm", "token": "…", "title": "…", "body": "…", "link": "/tickets/12" }] }
 *
 *   200 { "results": [{ "token": "…", "status": "sent" | "invalid" | "failed", "retryable": true }] }
 *
 * A relay key is `<id>.<secret>`: only the id travels, and the secret signs the body, so a captured request can't be
 * altered or replayed after a few minutes. `invalid` tokens are gone for good and the server forgets those devices.
 */
import { fromBase64url, toBase64url } from './base64url.ts'
import type { PushContent, SendResult } from './types.ts'

export type RelayProvider = 'fcm' | 'apns'

export interface RelayMessage extends PushContent {
  provider: RelayProvider
  token: string
}

export interface RelayResult extends SendResult {
  token: string
}

/** Messages per request; the server batches above this. */
export const RELAY_BATCH = 100
/** How far a request's timestamp may be from the relay's clock. */
export const RELAY_CLOCK_SKEW_S = 300

export const LIMITS = { title: 200, body: 500, link: 2000, server: 500, tag: 100, token: 4096 } as const

export const RELAY_HEADERS = {
  key: 'x-relay-key',
  timestamp: 'x-relay-timestamp',
  signature: 'x-relay-signature',
} as const

export interface RelayKey {
  id: string
  secret: string
}

/** `rk_live_abc.s3cr3t…` → id and secret. Ids are letters, digits, `_` and `-`; secrets at least 32 characters. */
export function parseRelayKey(value: string): RelayKey {
  const match = value.trim().match(/^([A-Za-z0-9_-]{3,64})\.([A-Za-z0-9_-]{32,200})$/)
  if (!match) throw new Error('A relay key looks like <id>.<secret>, with a secret of at least 32 characters')
  return { id: match[1]!, secret: match[2]! }
}

/** A list of keys, separated by commas, spaces or new lines (the relay's RELAY_KEYS secret). */
export function parseRelayKeys(value: string | undefined): Map<string, string> {
  const keys = new Map<string, string>()
  for (const part of (value ?? '').split(/[\s,]+/).filter(Boolean)) {
    const key = parseRelayKey(part)
    keys.set(key.id, key.secret)
  }
  return keys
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

export async function signRelayRequest(key: RelayKey, body: string, now = Date.now()): Promise<Record<string, string>> {
  const timestamp = String(Math.floor(now / 1000))
  return {
    [RELAY_HEADERS.key]: key.id,
    [RELAY_HEADERS.timestamp]: timestamp,
    [RELAY_HEADERS.signature]: toBase64url(await hmac(key.secret, `${timestamp}.${body}`)),
  }
}

export type RelayAuth =
  { ok: true; keyId: string } | { ok: false; reason: 'missing' | 'unknown_key' | 'stale' | 'bad_signature' }

/** Checks a request's signature against the relay's keys, in constant time. */
export async function verifyRelayRequest(
  keys: Map<string, string>,
  headers: Headers,
  body: string,
  now = Date.now(),
): Promise<RelayAuth> {
  const id = headers.get(RELAY_HEADERS.key)
  const timestamp = headers.get(RELAY_HEADERS.timestamp)
  const signature = headers.get(RELAY_HEADERS.signature)
  if (!id || !timestamp || !signature || !/^\d{1,12}$/.test(timestamp)) return { ok: false, reason: 'missing' }
  const secret = keys.get(id)
  if (!secret) return { ok: false, reason: 'unknown_key' }
  if (Math.abs(Number(timestamp) - Math.floor(now / 1000)) > RELAY_CLOCK_SKEW_S) return { ok: false, reason: 'stale' }
  const expected = await hmac(secret, `${timestamp}.${body}`)
  let given: Uint8Array
  try {
    given = fromBase64url(signature)
  } catch {
    return { ok: false, reason: 'bad_signature' }
  }
  let difference = given.length ^ expected.length
  for (let i = 0; i < expected.length; i++) difference |= expected[i]! ^ (given[i] ?? 0)
  return difference === 0 ? { ok: true, keyId: id } : { ok: false, reason: 'bad_signature' }
}

/** Trims a message to the protocol's limits (the relay refuses longer fields). */
export function clampMessage(message: RelayMessage): RelayMessage {
  const cut = (value: string | undefined, max: number) =>
    value === undefined ? undefined : value.length > max ? `${value.slice(0, max - 1)}…` : value
  return {
    provider: message.provider,
    token: message.token,
    title: cut(message.title, LIMITS.title)!,
    ...(message.body && { body: cut(message.body, LIMITS.body) }),
    ...(message.link && message.link.length <= LIMITS.link && { link: message.link }),
    ...(message.server && message.server.length <= LIMITS.server && { server: message.server }),
    ...(message.tag && { tag: message.tag.slice(0, LIMITS.tag) }),
  }
}
