import { and, like, lt, sql } from 'drizzle-orm'
import * as tables from '../../db/schema'
import type { UsageDatabase } from './usage-counts'

/**
 * Single use for the control plane's signed tokens: each `jti` is recorded (hashed) in `settings` the first time it's
 * seen, and refused after that. Explicit imports and the database as an argument, so tests run it on SQLite.
 */

async function hashId(jti: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(jti))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Records a token id under `prefix`; false when it was used before. */
export async function claimTokenId(database: UsageDatabase, prefix: string, jti: string, now = Date.now()) {
  const rows = await database
    .insert(tables.settings)
    .values({ key: `${prefix}${await hashId(jti)}`, value: { usedAt: now } })
    .onConflictDoNothing()
    .returning({ key: tables.settings.key })
  return rows.length > 0
}

/** Drops token ids under `prefix` used more than `olderThanMs` before `now`. */
export async function pruneTokenIds(database: UsageDatabase, prefix: string, olderThanMs: number, now = Date.now()) {
  const s = tables.settings
  await database
    .delete(s)
    .where(and(like(s.key, `${prefix}%`), lt(sql`json_extract(${s.value}, '$.usedAt')`, now - olderThanMs)))
}
