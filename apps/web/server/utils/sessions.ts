import type { H3Event } from 'h3'
import { and, desc, eq, isNull, lt, max, ne, or } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * Signed-in devices. The session cookie is sealed and stateless, so each sign-in also writes a `sessions` row and seals
 * its id (`secure.sid`, server-only) into the cookie. The session middleware (server/middleware/1.session.ts) refuses a cookie whose row
 * is revoked or gone, which lets people sign out other devices and lets admins suspend accounts.
 */

/** `lastSeenAt` is written at most this often per session. */
export const SESSION_TOUCH_MS = 60_000
/** Devices unused this long are forgotten (and signed out). */
export const SESSION_IDLE_DAYS = 90

type SessionRow = typeof schema.sessions.$inferSelect

function deviceFields(event: H3Event) {
  return { ip: clientIp(event)?.slice(0, 64) ?? null, userAgent: getRequestHeader(event, 'user-agent')?.slice(0, 512) || null }
}

/** Records a new signed-in device and returns its id, for the sealed cookie. */
export async function createSessionRecord(event: H3Event, userId: string, id = randomToken(16), options: { verified?: boolean } = {}) {
  await db
    .insert(schema.sessions)
    .values({ id, userId, lastSeenAt: new Date(), verifiedAt: options.verified ? new Date() : null, ...deviceFields(event) })
    .onConflictDoNothing()
  return id
}

/**
 * A cookie from before devices were recorded (no `sid`): it keeps working and gets a row. The id is derived from the
 * cookie's own session id, so parallel first requests from that browser share one row instead of making several.
 */
export async function adoptLegacySession(event: H3Event, userId: string, cookieSessionId: string) {
  return createSessionRecord(event, userId, `l_${(await sha256(`legacy:${cookieSessionId}`)).slice(0, 30)}`)
}

/** Ends one session (sign-out, or a new sign-in on the same browser). */
export async function endSession(id: string) {
  await db.update(schema.sessions).set({ revokedAt: new Date() }).where(and(eq(schema.sessions.id, id), isNull(schema.sessions.revokedAt)))
}

/** Signs a person out everywhere, or everywhere but `except` (the device making the change). Returns how many ended. */
export async function revokeSessions(userId: string, options: { except?: string | null } = {}) {
  const rows = await db
    .update(schema.sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.sessions.userId, userId), isNull(schema.sessions.revokedAt), options.except ? ne(schema.sessions.id, options.except) : undefined))
    .returning({ id: schema.sessions.id })
  return rows.length
}

/** Updates `lastSeenAt` (and the address) when the last update is older than a minute. Doesn't delay the response. */
export function touchSession(event: H3Event, row: Pick<SessionRow, 'id' | 'lastSeenAt'>) {
  if (Date.now() - row.lastSeenAt.getTime() < SESSION_TOUCH_MS) return
  const ip = clientIp(event)?.slice(0, 64) ?? null
  event.waitUntil(
    db
      .update(schema.sessions)
      .set({ lastSeenAt: new Date(), ...(ip && { ip }) })
      .where(eq(schema.sessions.id, row.id))
      .then(() => {})
      .catch((error) => useLogger('auth').warn('could not update session', error instanceof Error ? error.message : error)),
  )
}

/** The current browser's session id, from the sealed cookie. */
export async function currentSessionId(event: H3Event) {
  return deviceIdOf(await getUserSession(event))
}

/** The device id sealed into a session (server-only `secure` data). */
export function deviceIdOf(session: { secure?: { sid?: unknown } }) {
  return typeof session.secure?.sid === 'string' ? session.secure.sid : null
}

/**
 * For WebSocket upgrades, which don't pass through the session middleware: whether the sealed session is still good
 * (account exists and isn't suspended, device not revoked). Cookies without a device id are adopted on their next
 * ordinary request, so they pass here.
 */
export async function sessionStillValid(session: { user?: { id: string }; secure?: { sid?: unknown } }) {
  if (!session.user) return false
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, session.user.id), columns: { id: true, isGuest: true, suspendedAt: true } })
  if (!user || user.suspendedAt) return false
  const sid = deviceIdOf(session)
  if (user.isGuest || !sid) return true
  const device = await db.query.sessions.findFirst({ where: and(eq(schema.sessions.id, sid), eq(schema.sessions.userId, user.id)), columns: { revokedAt: true } })
  return !!device && !device.revokedAt
}

/** App sign-ins appear among the devices with this prefix on the grant's id. */
export const APP_DEVICE_PREFIX = 'app_'

/**
 * A person's active devices, most recent first, for the Account page: browser sessions and the desktop and mobile
 * app's sign-ins. `current` is the browser session or app grant making the request.
 */
export async function listDevices(userId: string, current: { sessionId: string | null; appGrant: string | null }): Promise<DeviceDTO[]> {
  const [rows, grants, pushes] = await Promise.all([
    db
      .select()
      .from(schema.sessions)
      .where(and(eq(schema.sessions.userId, userId), isNull(schema.sessions.revokedAt)))
      .orderBy(desc(schema.sessions.lastSeenAt))
      .limit(100),
    db
      .select({ id: schema.apiTokens.id, ip: schema.apiTokens.ip, userAgent: schema.apiTokens.userAgent, createdAt: schema.apiTokens.createdAt, lastUsedAt: schema.apiTokens.lastUsedAt })
      .from(schema.apiTokens)
      .where(and(eq(schema.apiTokens.userId, userId), eq(schema.apiTokens.clientId, NATIVE_APP.clientId)))
      .limit(100),
    db.select({ grantId: schema.pushDevices.grantId, platform: schema.pushDevices.platform }).from(schema.pushDevices).where(eq(schema.pushDevices.userId, userId)),
  ])
  const apps = grants.map((g): DeviceDTO => {
    const info = parseUserAgent(g.userAgent)
    const platform = pushes.find((p) => p.grantId === g.id)?.platform
    const os = info.os ?? (platform === 'android' ? 'Android' : platform === 'ios' ? 'iOS' : null)
    return {
      id: `${APP_DEVICE_PREFIX}${g.id}`,
      kind: 'app',
      label: os ? `${NATIVE_APP.name} on ${os}` : NATIVE_APP.name,
      browser: NATIVE_APP.name,
      os,
      mobile: info.mobile || platform === 'android' || platform === 'ios',
      ip: g.ip,
      createdAt: g.createdAt,
      lastSeenAt: g.lastUsedAt ?? g.createdAt,
      current: g.id === current.appGrant,
    }
  })
  const browsers = rows.map((r): DeviceDTO => {
    const info = parseUserAgent(r.userAgent)
    return {
      id: r.id,
      kind: 'browser',
      label: deviceLabel(r.userAgent),
      browser: info.browser,
      os: info.os,
      mobile: info.mobile,
      ip: r.ip,
      createdAt: r.createdAt,
      lastSeenAt: r.lastSeenAt,
      current: r.id === current.sessionId,
    }
  })
  const seen = (d: DeviceDTO) => new Date(d.lastSeenAt).getTime()
  return [...browsers, ...apps].sort((a, b) => Number(b.current) - Number(a.current) || seen(b) - seen(a))
}

/** When each person was last active in a browser (their newest session's `lastSeenAt`). At most 100 ids per query (D1). */
export async function lastActiveFor(userIds: string[]) {
  const map = new Map<string, Date>()
  for (let i = 0; i < userIds.length; i += 90) {
    const ids = userIds.slice(i, i + 90)
    const rows = await db
      .select({ userId: schema.sessions.userId, at: max(schema.sessions.lastSeenAt) })
      .from(schema.sessions)
      .where(inList(schema.sessions.userId, ids))
      .groupBy(schema.sessions.userId)
    for (const r of rows) if (r.at) map.set(r.userId, r.at instanceof Date ? r.at : new Date(Number(r.at)))
  }
  return map
}

/** Daily housekeeping: drop sessions revoked a month ago, and devices unused for `SESSION_IDLE_DAYS` (signing them out). */
export async function pruneSessions() {
  const now = Date.now()
  await db
    .delete(schema.sessions)
    .where(
      or(
        lt(schema.sessions.revokedAt, new Date(now - 30 * 86_400_000)),
        lt(schema.sessions.lastSeenAt, new Date(now - SESSION_IDLE_DAYS * 86_400_000)),
      ),
    )
}
