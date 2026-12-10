import type { H3Event } from 'h3'
import { inArray, lt, sql } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * Rate limits kept in the database, so they hold on every Worker isolate and Node process. A window starts with the
 * first attempt and lasts `windowMs`; after it the count starts again. One row per key, one upsert per counted attempt.
 */
export interface LimitRule {
  key: string
  /** Attempts allowed in a window. */
  limit: number
  windowMs: number
}

export interface LimitResult {
  allowed: boolean
  /** Seconds until the window that refused ends (or the shortest window, when allowed). */
  retryAfter: number
}

function verdict(rules: LimitRule[], rows: { key: string; windowStart: number; count: number }[], now: number, blocked: (count: number, limit: number) => boolean): LimitResult {
  let allowed = true
  let retryAfter = 0
  for (const rule of rules) {
    const row = rows.find((r) => r.key === rule.key)
    if (!row || row.windowStart <= now - rule.windowMs) continue
    const seconds = Math.max(1, Math.ceil((row.windowStart + rule.windowMs - now) / 1000))
    if (blocked(row.count, rule.limit)) {
      retryAfter = allowed ? seconds : Math.max(retryAfter, seconds)
      allowed = false
    } else if (allowed) {
      retryAfter = retryAfter ? Math.min(retryAfter, seconds) : seconds
    }
  }
  return { allowed, retryAfter }
}

/**
 * Counts one attempt against each rule: one statement per distinct window length. `allowed` is false once a count is
 * over its limit, or, with `failures`, once it reaches it: the failure that uses up the limit already reports the lock.
 */
export async function hitRateLimits(rules: LimitRule[], options: { failures?: boolean } = {}): Promise<LimitResult> {
  const now = Date.now()
  const rows: { key: string; windowStart: number; count: number }[] = []
  for (const windowMs of new Set(rules.map((r) => r.windowMs))) {
    const fresh = sql`${schema.rateLimits.windowStart} > ${now - windowMs}`
    rows.push(
      ...(await db
        .insert(schema.rateLimits)
        .values(rules.filter((r) => r.windowMs === windowMs).map((r) => ({ key: r.key, windowStart: now, count: 1 })))
        .onConflictDoUpdate({
          target: schema.rateLimits.key,
          set: {
            // Both read the row as it was: an old window restarts now with this attempt.
            count: sql`CASE WHEN ${fresh} THEN ${schema.rateLimits.count} + 1 ELSE 1 END`,
            windowStart: sql`CASE WHEN ${fresh} THEN ${schema.rateLimits.windowStart} ELSE ${now} END`,
          },
        })
        .returning()),
    )
  }
  return verdict(rules, rows, now, options.failures ? (count, limit) => count >= limit : (count, limit) => count > limit)
}

/** Counts a failure: 429 when it uses up a limit, else nothing. Pair with `refuseWhileLimited` before the attempt. */
export async function countFailure(event: H3Event, rules: LimitRule[]) {
  const result = await hitRateLimits(rules, { failures: true })
  if (!result.allowed) throw tooManyAttempts(event, result.retryAfter)
}

export async function hitRateLimit(key: string, limit: number, windowMs: number) {
  return hitRateLimits([{ key, limit, windowMs }])
}

/** Whether another attempt is allowed, without counting one (for limits on failures). */
export async function checkRateLimits(rules: LimitRule[]): Promise<LimitResult> {
  const rows = await db.select().from(schema.rateLimits).where(inArray(schema.rateLimits.key, rules.map((r) => r.key)))
  return verdict(rules, rows, Date.now(), (count, limit) => count >= limit)
}

export async function clearRateLimit(key: string) {
  await db.delete(schema.rateLimits).where(inArray(schema.rateLimits.key, [key]))
}

/** 429 with `Retry-After` and "Too many attempts. Try again in N minutes." */
export function tooManyAttempts(event: H3Event, retryAfter: number, message = 'Too many attempts.') {
  setResponseHeader(event, 'Retry-After', retryAfter)
  return createError({ status: 429, message: `${message} ${retryAfterText(retryAfter)}`, data: { code: 'rate_limited', retryAfter } })
}

/** Counts this attempt; 429 when it is one too many. For endpoints where every attempt counts. */
export async function limitAttempts(event: H3Event, rules: LimitRule[]) {
  const result = await hitRateLimits(rules)
  if (!result.allowed) throw tooManyAttempts(event, result.retryAfter)
}

/**
 * For checks too frequent to read the limits first (API calls): on a failure only, 429 if the address is already
 * locked out (a read, no write), else count it. Right answers are never slowed down; guessing them stays hopeless.
 */
export async function countFailureUnlessLimited(event: H3Event, rules: LimitRule[]) {
  await refuseWhileLimited(event, rules)
  await countFailure(event, rules)
}

/** 429 when the failures counted so far reach a limit. Pair with `countFailure` after a failure. */
export async function refuseWhileLimited(event: H3Event, rules: LimitRule[]) {
  const result = await checkRateLimits(rules)
  if (!result.allowed) throw tooManyAttempts(event, result.retryAfter)
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/**
 * Sign-in and other public auth endpoints (docs/admin/bot-protection.md lists them). `failures` rules count only
 * failed attempts; the others count every attempt.
 */
export const AUTH_LIMITS = {
  /** Wrong passwords per account (email), from anywhere. A successful sign-in clears it. */
  loginAccount: { limit: 10, windowMs: 15 * MINUTE },
  /** Wrong passwords from one address, across accounts (password spraying). */
  loginAddress: { limit: 30, windowMs: 15 * MINUTE },
  /** Wrong second factors (app code, recovery code, passkey) per account, and from one address. Success clears the first. */
  twoFactorAccount: { limit: 5, windowMs: 15 * MINUTE },
  twoFactorAddress: { limit: 30, windowMs: 15 * MINUTE },
  /** Passkey sign-ins that fail per address, and passkey prompts started per address. */
  passkeyFailures: { limit: 30, windowMs: 15 * MINUTE },
  passkeyOptions: { limit: 60, windowMs: 10 * MINUTE },
  /** Wrong current password when changing it, per account. */
  passwordChange: { limit: 5, windowMs: 15 * MINUTE },
  /** Sign-up attempts per address. */
  register: { limit: 20, windowMs: HOUR },
  /** Password reset requests per email (stops mail bombing) and per address. */
  forgotEmail: { limit: 5, windowMs: HOUR },
  forgotAddress: { limit: 20, windowMs: HOUR },
  /** Invalid or expired reset links per address. */
  resetFailures: { limit: 10, windowMs: 15 * MINUTE },
  /** New guest accounts per address. */
  guest: { limit: 20, windowMs: HOUR },
  /** Username checks per address (they tell whether a name exists). */
  nameAvailable: { limit: 120, windowMs: 10 * MINUTE },
  /** OAuth token requests per client and address, and client registrations per address. */
  oauthToken: { limit: 30, windowMs: 10 * MINUTE },
  oauthRegister: { limit: 20, windowMs: HOUR },
  /** Unknown access tokens, API keys, login links and bad launch signatures per address. */
  badCredential: { limit: 30, windowMs: 15 * MINUTE },
} as const satisfies Record<string, Omit<LimitRule, 'key'>>

/** A rule from `AUTH_LIMITS` for one key. */
export function authLimit(kind: keyof typeof AUTH_LIMITS, key: string): LimitRule {
  return { key: `auth:${kind}:${key}`, ...AUTH_LIMITS[kind] }
}

/** Emails are hashed in keys, so the table doesn't collect addresses people typed. */
export async function emailKey(email: string) {
  return (await sha256(email.trim().toLowerCase())).slice(0, 32)
}

let warnedAboutProxy = false

/**
 * The client's network address, per `NUXT_TRUST_PROXY` (shared/utils/client-ip.ts): forwarding headers are only
 * believed when configured, and `CF-Connecting-IP` on Cloudflare.
 */
export function clientIp(event: H3Event): string | null {
  const cloudflare = !!event.context.cloudflare
  const trust = parseTrustProxy(useRuntimeConfig(event).trustProxy)
  const forwardedFor = getRequestHeader(event, 'x-forwarded-for')
  if (!cloudflare && trust.mode === 'none' && forwardedFor && !warnedAboutProxy && !import.meta.dev) {
    warnedAboutProxy = true
    useLogger('rate-limit').warn('requests come through a proxy but NUXT_TRUST_PROXY is not set, so everyone shares the proxy address in rate limits. Set NUXT_TRUST_PROXY (docs/reference/environment-variables.md).')
  }
  return pickClientIp({ cloudflare, trust, socket: getRequestIP(event), forwardedFor, cfConnectingIp: getRequestHeader(event, 'cf-connecting-ip') })
}

/** `clientIp` as a rate-limit key (IPv6 by /64). */
export function clientAddressKey(event: H3Event) {
  return addressKey(clientIp(event))
}

/** What people outside the team may post, per person and per address. */
export const OUTSIDE_LIMITS = {
  ticket: { limit: 5, windowMs: 60 * 60_000, what: 'tickets' },
  reply: { limit: 30, windowMs: 10 * 60_000, what: 'replies' },
  message: { limit: 40, windowMs: 10 * 60_000, what: 'messages' },
  conversation: { limit: 5, windowMs: 60 * 60_000, what: 'chats' },
} as const

/**
 * Stops people outside the team (and guests) posting faster than anyone would by hand. The team is never limited.
 * Counts both the account and the network address, so new guest accounts from one address don't get around it.
 */
export async function limitOutsidePosting(event: H3Event, user: { id: string; role: string; isGuest: boolean }, kind: keyof typeof OUTSIDE_LIMITS) {
  if (!user.isGuest && INTERNAL_ROLES.includes(user.role as (typeof INTERNAL_ROLES)[number])) return
  const rule = OUTSIDE_LIMITS[kind]
  const { allowed, retryAfter } = await hitRateLimits(
    [`${kind}:user:${user.id}`, `${kind}:ip:${clientAddressKey(event)}`].map((key) => ({ key, limit: rule.limit, windowMs: rule.windowMs })),
  )
  if (!allowed) {
    setResponseHeader(event, 'Retry-After', retryAfter)
    throw createError({ status: 429, message: `You’ve sent a lot of ${rule.what} in a short time. Please wait ${Math.ceil(retryAfter / 60)} minute${retryAfter > 60 ? 's' : ''} and try again.` })
  }
}

/** Throws a 429 when `key` was used more than `limit` times in the window. */
export async function enforceRateLimit(event: H3Event, key: string, limit: number, windowMs: number, what: string) {
  const { allowed, retryAfter } = await hitRateLimit(key, limit, windowMs)
  if (allowed) return
  setResponseHeader(event, 'Retry-After', retryAfter)
  const minutes = Math.ceil(retryAfter / 60)
  throw createError({ status: 429, message: `Too many ${what}. Please wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.` })
}

/** Old windows: removed by the daily job. */
export async function pruneRateLimits() {
  await db.delete(schema.rateLimits).where(lt(schema.rateLimits.windowStart, Date.now() - 24 * 60 * 60_000))
}
