import type { H3Event } from 'h3'
import { and, eq, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm'
import { ulid } from 'ulid'
import { db, schema } from 'hub:db'

type UserRow = typeof schema.users.$inferSelect

export function toPublicUser(user: UserRow): PublicUser {
  return {
    id: user.id,
    name: displayName(user),
    username: user.isGuest ? null : user.name,
    email: user.email,
    role: user.role,
    isAdmin: user.role === 'admin' && !user.isGuest,
    isGuest: user.isGuest,
    isInternal: isInternal(user),
    avatarUrl: avatarUrl(user),
    suspended: !!user.suspendedAt,
  }
}

/** The name shown for a person: their display name, else their username. Guests and deleted people get a label. */
export function displayName(user: { id: string; name: string | null; displayName?: string | null; isGuest?: boolean } | null | undefined) {
  if (!user) return 'Deleted user'
  return user.displayName || user.name || `Guest ${user.id.slice(-6).toLowerCase()}`
}

/**
 * Matches people by what `displayName` shows for them, their username or their email (team-only searches). A guest
 * with no name is found by their label: `Guest 4k9x2m`, a start of it (`guest 4k9`), or `guest` for every such guest.
 */
export function personMatches(u: typeof schema.users, q: string): SQL {
  const guest = /^guest(?:\s+([0-9a-z]{1,6}))?$/i.exec(q.trim())
  const unnamed = and(isNull(u.name), or(isNull(u.displayName), eq(u.displayName, '')))
  return or(
    likeText(u.name, q),
    likeText(u.displayName, q),
    likeText(u.email, q),
    guest ? and(unnamed, guest[1] ? sql`substr(${u.id}, -6) like ${`${guest[1]}%`}` : undefined) : undefined,
  )!
}

/**
 * Where a person's profile picture is served (server/routes/avatars/[file].get.ts). The file name is random and
 * changes with every upload, so the URL works as a capability: only people who were shown the person get it.
 */
export function avatarUrl(user: { avatarKey?: string | null }) {
  return user.avatarKey ? sitePath(`/${unprefixedBlobPath(user.avatarKey)}`) : null
}

export function suspendedError() {
  return createError({ status: 403, message: 'This account is suspended. Ask an admin if you think this is a mistake.', data: { code: 'suspended' } })
}

/**
 * Signs a person in on this browser: records the device (server/utils/sessions.ts) and seals its id into the cookie.
 * Refused for suspended accounts, whichever way they signed in. A session the cookie already held is ended.
 * `verified`: the person just proved who they are (password or passkey), so security changes don't ask again for a
 * while (server/utils/two-factor/accounts.ts). Accounts with two-factor sign-in must have passed it before this is called.
 */
export async function startSession(event: H3Event, user: UserRow, options: { verified?: boolean } = {}) {
  if (user.suspendedAt) throw suspendedError()
  const previous = await getUserSession(event)
  const sid = user.isGuest ? undefined : await createSessionRecord(event, user.id, undefined, options)
  const previousSid = deviceIdOf(previous)
  if (previousSid && previousSid !== sid) await endSession(previousSid)
  const twoFactorSetup = await mustSetUpTwoFactor(user)
  await replaceUserSession(event, { user: toPublicUser(user), loggedInAt: Date.now(), ...(twoFactorSetup && { twoFactorSetup }), ...(sid && { secure: { sid } }) })
}

/** Rewrites the session's copy of the user (after a role or profile change) without starting a new session. */
export async function refreshSessionUser(event: H3Event, user: UserRow) {
  const session = await getUserSession(event)
  if (session.user?.id !== user.id) return
  const { id: _id, ...data } = session
  await replaceUserSession(event, { ...data, user: toPublicUser(user), twoFactorSetup: (await mustSetUpTwoFactor(user)) || undefined })
}

/**
 * The signed-in user (registered or guest). Throws 401 when there is no session, or when the account behind it was
 * deleted (its session cookie may still exist on another device).
 */
export async function requireUser(event: H3Event) {
  const apiUser = event.context.apiUser as PublicUser | undefined
  if (apiUser) return apiUser // a personal access token (server/utils/api-tokens.ts), already checked
  const { user } = await requireUserSession(event)
  // The session middleware (server/middleware/1.session.ts) already loaded the account on this request.
  const exists = event.context.sessionAccount?.id === user.id || (await db.query.users.findFirst({ where: eq(schema.users.id, user.id), columns: { id: true } }))
  if (!exists) {
    await clearUserSession(event)
    throw createError({ status: 401, message: 'This account no longer exists' })
  }
  setEventActor(event, { type: 'user', id: user.id, name: user.name })
  return user
}

/** A registered (non-guest) user, internal or external. */
export async function requireMember(event: H3Event) {
  const user = await requireUser(event)
  if (user.isGuest) throw createError({ status: 401, message: 'Please sign in to continue' })
  return user
}

/** The role is re-read from the database so promotions and demotions take effect immediately. */
export async function currentRole(userId: string) {
  const row = await db.query.users.findFirst({ where: eq(schema.users.id, userId), columns: { role: true, isGuest: true } })
  return row && !row.isGuest ? row.role : null
}

export async function requireAdmin(event: H3Event) {
  const user = await requireMember(event)
  if ((await currentRole(user.id)) !== 'admin') throw createError({ status: 403, message: 'Admins only' })
  return user
}

/**
 * Someone on the team (admin, member or viewer): projects, tasks, all tickets and the support inbox. People outside
 * the team get a 404 so internal resources cannot be probed.
 */
export async function requireInternal(event: H3Event) {
  const user = await requireMember(event)
  const role = await currentRole(user.id)
  if (!role || !isInternal({ role })) throw createError({ status: 404, message: 'Not found' })
  return { ...user, role, isInternal: true }
}

/** Anyone who may change tasks, projects, tickets and support conversations: admins and members, not viewers. */
export async function requireEditor(event: H3Event) {
  const user = await requireInternal(event)
  if (!isStaff(user)) throw createError({ status: 403, message: 'Viewers cannot make changes' })
  return user
}

/** Same people as `requireEditor`; reads better in support (ticket and conversation) handlers. */
export const requireStaff = requireEditor

/** The current role from the database (not the session copy) applied to a session user. */
export async function withFreshRole<T extends { id: string; role: UserRole; isGuest: boolean }>(user: T) {
  const role = (await currentRole(user.id)) ?? user.role
  return { ...user, role, isAdmin: role === 'admin' && !user.isGuest, isInternal: isInternal({ role, isGuest: user.isGuest }) }
}

/**
 * Returns the current user, creating an anonymous guest (and its session) on first use. Guests can open tickets and
 * chat with support; registering later upgrades the same row.
 */
export async function ensureUser(event: H3Event) {
  const apiUser = event.context.apiUser as PublicUser | undefined
  if (apiUser) return apiUser
  const session = await getUserSession(event)
  if (session.user) {
    const exists = event.context.sessionAccount?.id === session.user.id || (await db.query.users.findFirst({ where: eq(schema.users.id, session.user.id), columns: { id: true } }))
    if (exists) {
      setEventActor(event, { type: 'user', id: session.user.id, name: session.user.name })
      return session.user
    }
  }
  // A visitor's first ticket or chat creates their guest account: that's where bots are stopped.
  await requireCaptcha(event)
  await limitAttempts(event, [authLimit('guest', clientAddressKey(event))])
  const [guest] = await db.insert(schema.users).values({ id: ulid(), isGuest: true, role: 'external' }).returning()
  await startSession(event, guest!)
  const user = toPublicUser(guest!)
  setEventActor(event, { type: 'user', id: user.id, name: user.name })
  return user
}


export async function isSuspended(userId: string) {
  const row = await db.query.users.findFirst({ where: eq(schema.users.id, userId), columns: { suspendedAt: true } })
  return !!row?.suspendedAt
}

/** `ids` minus suspended accounts (for mentions and other notifications people chose to send). */
export async function withoutSuspended(ids: string[]) {
  if (!ids.length) return ids
  const suspended = new Set<string>()
  for (let i = 0; i < ids.length; i += 90) {
    const rows = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(and(inArray(schema.users.id, ids.slice(i, i + 90)), isNotNull(schema.users.suspendedAt)))
    for (const r of rows) suspended.add(r.id)
  }
  return ids.filter((id) => !suspended.has(id))
}

export function randomToken(bytes = 32) {
  const data = crypto.getRandomValues(new Uint8Array(bytes))
  return Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function sha256(input: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
