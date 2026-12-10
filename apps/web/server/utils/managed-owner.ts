import type { H3Event } from 'h3'
import { and, eq, isNull, like, lt, sql } from 'drizzle-orm'
import { ulid } from 'ulid'
import { db, schema } from 'hub:db'

/**
 * Managed mode: the workspace owner is created by the hosting service's control plane, not by the first person to
 * sign up. The control plane signs an owner-bootstrap token (shared/utils/entitlements.ts), posts it to
 * `POST /api/managed/owner`, and gets back a one-time sign-in link to send the owner's browser to.
 * Contract: apps/docs/guide/managed-mode.md.
 */
const log = useLogger('managed')

/** How long the returned sign-in link works. */
export const OWNER_LINK_TTL_SECONDS = 10 * 60
const JTI_PREFIX = 'managed.bootstrap.jti.'
const LINK_PREFIX = 'managed.signin.'

/** Records a token id; false when it was used before (each token works once). */
async function claimJti(jti: string) {
  const key = `${JTI_PREFIX}${await sha256(jti)}`
  const rows = await db.insert(schema.settings).values({ key, value: { usedAt: Date.now() } }).onConflictDoNothing().returning({ key: schema.settings.key })
  return rows.length > 0
}

/** Drops used token ids (tokens live 15 minutes at most) and sign-in links a day after they expired. */
async function prune() {
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000
  await db.delete(schema.settings).where(and(like(schema.settings.key, `${JTI_PREFIX}%`), lt(sql`json_extract(${schema.settings.value}, '$.usedAt')`, dayAgo)))
  await db.delete(schema.settings).where(and(like(schema.settings.key, `${LINK_PREFIX}%`), lt(sql`json_extract(${schema.settings.value}, '$.expiresAt')`, dayAgo)))
}

export type OwnerBootstrapResult = { userId: string; email: string; username: string; created: boolean; promoted: boolean; signInUrl: string; expiresAt: string }

export async function bootstrapOwner(event: H3Event, token: string): Promise<OwnerBootstrapResult> {
  const m = managedConfig(event)
  if (!m.managed) throw createError({ status: 404, message: 'Not found' })
  const c = useRuntimeConfig(event) as Record<string, unknown>
  const verified = await verifyOwnerBootstrapToken(token, { publicKeys: String(c.entitlementsPublicKey ?? ''), workspaceId: m.workspaceId })
  if (!verified.ok) {
    log.warn('owner bootstrap refused', { reason: verified.error })
    throw createError({ status: 401, message: `The owner token was refused: ${verified.error}`, data: { code: 'invalid_token' } })
  }
  const p = verified.payload
  if (!(await claimJti(p.jti))) throw createError({ status: 409, message: 'This owner token was already used', data: { code: 'token_used' } })
  await prune().catch(() => {})

  let user = await db.query.users.findFirst({ where: and(eq(schema.users.email, p.email), eq(schema.users.isGuest, false)) })
  let created = false
  let promoted = false
  if (user) {
    if (user.suspendedAt) throw createError({ status: 409, message: 'This account is suspended in the workspace', data: { code: 'suspended' } })
    if (user.botAppId) throw createError({ status: 409, message: 'This email belongs to an app', data: { code: 'not_a_person' } })
    if (user.role !== 'admin') {
      ;[user] = await db.update(schema.users).set({ role: 'admin' }).where(eq(schema.users.id, user.id)).returning()
      promoted = true
    }
  } else {
    // The owner is always allowed, whatever the plan's seats. No password: they arrive with the link below, and can
    // set one with "Forgot password" or use the hosting service's sign-in.
    ;[user] = await db
      .insert(schema.users)
      .values({ id: ulid(), email: p.email, name: await uniqueUsername(p.username, p.email.split('@')[0]), displayName: p.displayName ?? null, role: 'admin', isGuest: false })
      .returning()
    created = true
  }

  const linkToken = randomToken(32)
  const expiresAt = Date.now() + OWNER_LINK_TTL_SECONDS * 1000
  await setSetting(`${LINK_PREFIX}${await sha256(linkToken)}`, { userId: user!.id, expiresAt, usedAt: null })
  await audit(event, 'workspace.owner_set', { type: 'user', id: user!.id, name: user!.email ?? displayName(user!) }, { created, promoted }, { actor: { type: 'system', id: null, name: m.name } })
  log.info('owner bootstrapped', { userId: user!.id, created, promoted })
  return { userId: user!.id, email: p.email, username: user!.name ?? '', created, promoted, signInUrl: publicUrl(event, `/auth/managed/${linkToken}`), expiresAt: new Date(expiresAt).toISOString() }
}

type Redeemed = { ok: true; user: typeof schema.users.$inferSelect } | { ok: false; reason: 'invalid' | 'used' | 'expired' | 'suspended' }

/** Uses an owner sign-in link once. */
export async function redeemOwnerLink(token: string): Promise<Redeemed> {
  const key = `${LINK_PREFIX}${await sha256(token)}`
  const claimed = await db
    .update(schema.settings)
    .set({ value: sql`json_set(${schema.settings.value}, '$.usedAt', ${Date.now()})` })
    .where(and(eq(schema.settings.key, key), isNull(sql`json_extract(${schema.settings.value}, '$.usedAt')`)))
    .returning({ value: schema.settings.value })
  if (!claimed.length) {
    const exists = await db.query.settings.findFirst({ where: eq(schema.settings.key, key), columns: { key: true } })
    return { ok: false, reason: exists ? 'used' : 'invalid' }
  }
  const value = (typeof claimed[0]!.value === 'string' ? JSON.parse(claimed[0]!.value) : claimed[0]!.value) as { userId?: string; expiresAt?: number }
  if (!value.userId || typeof value.expiresAt !== 'number') return { ok: false, reason: 'invalid' }
  if (value.expiresAt <= Date.now()) return { ok: false, reason: 'expired' }
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, value.userId) })
  if (!user || user.isGuest) return { ok: false, reason: 'invalid' }
  if (user.suspendedAt) return { ok: false, reason: 'suspended' }
  return { ok: true, user }
}
