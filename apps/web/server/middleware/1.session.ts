import { and, eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * Checks every request that carries a session cookie against the database:
 *  - the account must still exist and not be suspended;
 *  - the cookie's device (`secure.sid`, server/utils/sessions.ts) must not be revoked or gone. Cookies sealed before devices
 *    were recorded have no `sid`: they get a row on their first request instead of being signed out.
 * It is one primary-key lookup joined to the account, and it replaces the account lookup `requireUser` used to make,
 * so checking every request costs no extra read; `lastSeenAt` is written at most once a minute.
 *
 * On page loads it also keeps the session's copy of the user (role, name, picture) in step with the database, so a
 * promotion or a profile change applies without signing out. API routes re-check the role themselves.
 */
export default defineEventHandler(async (event) => {
  const path = event.path
  if (path.startsWith('/_nuxt/') || path.startsWith('/__nuxt') || path.startsWith('/avatars/') || path.startsWith('/branding/')) return

  const session = await getUserSession(event)
  if (!session.user) return
  const sid = deviceIdOf(session)
  const [row] = await db
    .select({ account: schema.users, device: { id: schema.sessions.id, revokedAt: schema.sessions.revokedAt, lastSeenAt: schema.sessions.lastSeenAt } })
    .from(schema.users)
    .leftJoin(schema.sessions, and(eq(schema.sessions.id, sid ?? ''), eq(schema.sessions.userId, schema.users.id)))
    .where(eq(schema.users.id, session.user.id))
    .limit(1)

  const signOut = async (reason: string) => {
    useLogger('auth').info('session refused', { userId: session.user!.id, reason })
    await clearUserSession(event)
  }
  if (!row) return signOut('account deleted')
  const { account, device } = row
  if (account.suspendedAt) return signOut('account suspended')

  let currentSid = sid
  if (!account.isGuest) {
    if (!sid) currentSid = await adoptLegacySession(event, account.id, session.id)
    else if (!device || device.revokedAt) return signOut(device ? 'signed out from another device' : 'unknown session')
    else touchSession(event, device)
  }
  event.context.sessionAccount = account

  const fresh = toPublicUser(account)
  const isPage = event.method === 'GET' && !path.startsWith('/api/') && !path.startsWith('/_') && !path.startsWith('/files/') && !/\.\w+$/.test(path.split('?')[0]!)
  // Remember the address the team uses, for links in mail sent by scheduled jobs. Only trusted people count, so a
  // forged Host header from a stranger can't redirect those links.
  if (isPage && isStaff(fresh)) rememberSiteOrigin(event)
  const kept = session.user as unknown as Record<string, unknown>
  const stale = Object.entries(fresh).some(([key, value]) => JSON.stringify(value) !== JSON.stringify(kept[key]))
  // Sealed before a field existed (e.g. `username`): fill it in on any request, so handlers can rely on it.
  const incomplete = Object.keys(fresh).some((key) => !(key in kept))
  if (currentSid !== sid || incomplete || (stale && (isPage || path.startsWith('/api/_auth/session')))) {
    await replaceUserSession(event, { user: fresh, loggedInAt: session.loggedInAt, ...(currentSid && { secure: { sid: currentSid } }) })
  }
})
