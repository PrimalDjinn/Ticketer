// The cryptography behind personal paging: one-time codes that link a Telegram account or confirm an ntfy topic, the
// Telegram webhook's secret, button data, and the signed acknowledge and resolve links. WebCrypto only, so it runs on
// Node and Workers alike. Pure: no auto-imports, so tests/pages.test.ts can load it directly.
import { constantTimeEqual, toBase64url } from '../two-factor/codes'

const encoder = new TextEncoder()

/** Link codes and ntfy confirmation codes are valid this long, and work once. */
export const LINK_CODE_TTL_MS = 10 * 60_000
/** Signed acknowledge and resolve links work this long, once each. */
export const PAGE_LINK_TTL_MS = 24 * 60 * 60_000

export const PAGE_ACTIONS = ['ack', 'resolve', 'not-urgent'] as const
export type PageAction = (typeof PAGE_ACTIONS)[number]
/** What a signed link may do: never more than acknowledge or resolve. */
export const LINK_ACTIONS = ['ack', 'resolve'] as const
export type LinkAction = (typeof LINK_ACTIONS)[number]

/** 128 random bits, base64url (22 characters): fits Telegram's `start` parameter (64 of `A-Za-z0-9_-`). */
export function newLinkCode() {
  return toBase64url(crypto.getRandomValues(new Uint8Array(16)))
}

/** Six digits, for a person to type back from their ntfy app. */
export function newConfirmCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000
  return String(n).padStart(6, '0')
}

/** The stored form of a link or confirmation code: only the hash is kept. */
export async function hashLinkCode(code: string) {
  const digest = new Uint8Array(
    // The prefix keeps the project's former name: changing it would change the stored hashes.
    await crypto.subtle.digest('SHA-256', encoder.encode(`ticketer-channel-link:${code.trim()}`)),
  )
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** The code in `/start <code>` (what Telegram sends for `t.me/<bot>?start=<code>`), or null. */
export function telegramStartCode(text: string | undefined | null) {
  const m = /^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{16,64})\s*$/.exec(text ?? '')
  return m ? m[1]! : null
}

/**
 * Whether a Telegram webhook request is genuine: its path carries the random hook id and its
 * `X-Telegram-Bot-Api-Secret-Token` header the secret Tenzi registered. Both compared in constant time.
 */
export function telegramRequestOk(
  expected: { hookId: string; secret: string } | null,
  given: { hookId: string; secret: string | null | undefined },
) {
  if (!expected?.hookId || !expected.secret || !given.secret) return false
  const hook = constantTimeEqual(expected.hookId, given.hookId)
  const secret = constantTimeEqual(expected.secret, given.secret)
  return hook && secret
}

/** A random secret: base64url, which Telegram accepts for `secret_token` (`A-Za-z0-9_-`, up to 256 characters). */
export function newWebhookToken(bytes = 32) {
  return toBase64url(crypto.getRandomValues(new Uint8Array(bytes)))
}

/** Button data on a Telegram page: `ack:pg_…`. Telegram allows 64 bytes. */
export function pageButtonData(action: PageAction, pageId: string) {
  return `${action}:${pageId}`
}

export function readPageButtonData(data: string | undefined | null): { action: PageAction; pageId: string } | null {
  const m = /^(ack|resolve|not-urgent):(pg_[0-9a-z]{26})$/.exec(data ?? '')
  return m ? { action: m[1] as PageAction, pageId: m[2]! } : null
}

async function hmac(key: Uint8Array, message: string) {
  const k = await crypto.subtle.importKey('raw', new Uint8Array(key), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, encoder.encode(message)))
}

export interface PageLinkParams {
  pageId: string
  deliveryId: string
  action: LinkAction
  /** Expiry, seconds since 1970. */
  exp: number
}

/** The signature of a link: an HMAC over the page, the delivery, the action and the expiry. */
export async function signPageLink(key: Uint8Array, p: PageLinkParams) {
  return toBase64url(await hmac(key, `page-link:${p.pageId}:${p.deliveryId}:${p.action}:${p.exp}`))
}

/** Whether a link is genuine and unexpired. Whether it was used already is the caller's to check. */
export async function verifyPageLink(key: Uint8Array, p: PageLinkParams, signature: string, now = Date.now()) {
  if (!Number.isInteger(p.exp) || p.exp * 1000 < now) return false
  return constantTimeEqual(signature, await signPageLink(key, p))
}
