import type { H3Event } from 'h3'
import { lt, sql } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * Rate limits kept in the database, so they hold on every Worker isolate and Node process. Fixed windows: simple, and
 * exact enough to stop a script flooding the public forms.
 */
export async function hitRateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now()
  const start = now - (now % windowMs)
  const [row] = await db
    .insert(schema.rateLimits)
    .values({ key, windowStart: start, count: 1 })
    .onConflictDoUpdate({
      target: schema.rateLimits.key,
      set: {
        count: sql`CASE WHEN ${schema.rateLimits.windowStart} = ${start} THEN ${schema.rateLimits.count} + 1 ELSE 1 END`,
        windowStart: start,
      },
    })
    .returning()
  return { allowed: row!.count <= limit, retryAfter: Math.ceil((start + windowMs - now) / 1000) }
}

/** What people outside the team may post, per person and per address. */
export const OUTSIDE_LIMITS = {
  ticket: { limit: 5, windowMs: 60 * 60_000, what: 'tickets' },
  reply: { limit: 30, windowMs: 10 * 60_000, what: 'replies' },
  message: { limit: 40, windowMs: 10 * 60_000, what: 'messages' },
  conversation: { limit: 5, windowMs: 60 * 60_000, what: 'chats' },
} as const

/**
 * The visitor's network address. On Cloudflare the connecting address can't be forged; elsewhere trust the proxy's
 * X-Forwarded-For (Docker setups).
 */
export function clientIp(event: H3Event) {
  return (event.context.cloudflare ? getRequestHeader(event, 'cf-connecting-ip') : null) ?? getRequestIP(event, { xForwardedFor: true }) ?? null
}

/**
 * Stops people outside the team (and guests) posting faster than anyone would by hand. The team is never limited.
 * Counts both the account and the network address, so new guest accounts from one address don't get around it.
 */
export async function limitOutsidePosting(event: H3Event, user: { id: string; role: string; isGuest: boolean }, kind: keyof typeof OUTSIDE_LIMITS) {
  if (!user.isGuest && INTERNAL_ROLES.includes(user.role as (typeof INTERNAL_ROLES)[number])) return
  const rule = OUTSIDE_LIMITS[kind]
  const ip = clientIp(event) ?? 'unknown'
  for (const key of [`${kind}:user:${user.id}`, `${kind}:ip:${ip}`]) {
    const { allowed, retryAfter } = await hitRateLimit(key, rule.limit, rule.windowMs)
    if (!allowed) {
      setResponseHeader(event, 'Retry-After', retryAfter)
      throw createError({ status: 429, message: `You’ve sent a lot of ${rule.what} in a short time. Please wait ${Math.ceil(retryAfter / 60)} minute${retryAfter > 60 ? 's' : ''} and try again.` })
    }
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
