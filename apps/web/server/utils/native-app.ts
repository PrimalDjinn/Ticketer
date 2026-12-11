import type { H3Event } from 'h3'
import { and, eq, ne } from 'drizzle-orm'
import { deriveSecret } from 'nuxt/server'
import { db, schema } from 'hub:db'

/**
 * The desktop and mobile apps (apps/native). They load this web app from inside the app and call the server across
 * origins with `Authorization: Bearer tko_…`, a token from the built-in OAuth client (`NATIVE_APP`,
 * server/utils/oauth.ts). Such a token stands in for a session cookie on every route; cookies sent from the app's
 * origin are ignored (server/middleware/0.native-origin.ts). The realtime socket can't send headers, so the app
 * trades its token for a short-lived ticket first (`newRealtimeTicket`).
 */
const log = useLogger('native-app')

const BEARER = /^Bearer\s+(tko_[0-9a-f]{40})$/i

export function nativeBearer(event: H3Event) {
  return (getRequestHeader(event, 'authorization') ?? '').match(BEARER)?.[1] ?? null
}

/**
 * Makes the request act as the owner of an app token, like a session: `requireUser` and friends return them, and no
 * API scopes apply. Returns null for tokens of other clients (assistants, apps), which keep their old meaning here.
 * Throws 401 for unknown or expired tokens, so the app knows to refresh.
 */
export async function authenticateNativeToken(event: H3Event, raw: string) {
  const hash = await sha256(raw)
  const token = await db.query.apiTokens.findFirst({ where: eq(schema.apiTokens.keyHash, hash) })
  if (!token || !safeEqual(token.keyHash, hash)) {
    await countFailureUnlessLimited(event, [authLimit('badCredential', clientAddressKey(event))])
    throw apiError(401, 'invalid_token', 'Unknown or revoked token')
  }
  if (token.clientId !== NATIVE_APP.clientId || !token.scopes.includes(NATIVE_APP.scope)) return null
  if (token.expiresAt && token.expiresAt.getTime() < Date.now())
    throw apiError(401, 'token_expired', 'The access token has expired; refresh it')
  const owner = await db.query.users.findFirst({ where: eq(schema.users.id, token.userId) })
  if (!owner || owner.isGuest) throw apiError(401, 'invalid_token', 'The account behind this token no longer exists')
  if (owner.suspendedAt) {
    await revokeToken(raw)
    throw suspendedError()
  }

  const user = toPublicUser(owner)
  event.context.apiUser = user
  event.context.apiTokenId = token.id
  event.context.nativeAppGrant = token.id
  event.context.sessionAccount = owner
  setEventActor(event, { type: 'user', id: user.id, name: user.name })
  if (!token.lastUsedAt || Date.now() - token.lastUsedAt.getTime() > 60_000) {
    // The pages' requests come from the system's web view, whose user agent names the device (Account > Devices).
    const ip = clientIp(event)?.slice(0, 64) ?? null
    const userAgent = getRequestHeader(event, 'user-agent')?.slice(0, 512) || null
    event.waitUntil(
      db
        .update(schema.apiTokens)
        .set({
          lastUsedAt: new Date(),
          ...(ip && { ip }),
          ...(userAgent && !userAgent.startsWith('Tenzi/') && { userAgent }),
        })
        .where(eq(schema.apiTokens.id, token.id))
        .then(() => {}),
    )
  }
  return { user, token }
}

/**
 * Signs a person out of the app on every device, or every device but `except` (the app grant making the change): their
 * access and refresh tokens stop working at once. Used when the password changes or is reset, when an admin resets
 * their two-factor sign-in, and on suspension. Returns how many sign-ins ended.
 */
export async function revokeAppGrants(userId: string, options: { except?: string | null } = {}) {
  const rows = await db
    .delete(schema.apiTokens)
    .where(
      and(
        eq(schema.apiTokens.userId, userId),
        eq(schema.apiTokens.clientId, NATIVE_APP.clientId),
        options.except ? ne(schema.apiTokens.id, options.except) : undefined,
      ),
    )
    .returning({ id: schema.apiTokens.id })
  // Its phones stop getting pushes (the foreign key does this too where SQLite enforces it).
  if (rows.length)
    await db.delete(schema.pushDevices).where(
      inList(
        schema.pushDevices.grantId,
        rows.map((r) => r.id),
      ),
    )
  if (rows.length) log.info('app sign-ins ended', { userId, count: rows.length })
  return rows.length
}

/** The app grant (api_tokens row) behind this request, when the app is making it. */
export function currentAppGrant(event: H3Event): string | null {
  return (event.context.nativeAppGrant as string | undefined) ?? null
}

// ---------------------------------------------------------------------------------------------------------------------
// Realtime tickets: `<userId>.<expiry>.<nonce>.<signature>`, HMAC-SHA256 under a key derived from the app secret.
// Stateless, so a ticket made by a Worker can be checked in the Durable Object that holds the sockets.
// ---------------------------------------------------------------------------------------------------------------------

const TICKET_TTL_MS = 60_000
let ticketKey: Promise<CryptoKey> | undefined
// Tickets already used, per process or Durable Object (where every socket opens): a ticket opens one connection.
const usedTickets = new Map<string, number>()

function key() {
  // The label keeps the project's former name: changing it would change the derived key.
  ticketKey ??= deriveSecret('ticketer:realtime-ticket').then((hex) => {
    const raw = new Uint8Array(hex.match(/../g)!.map((byte) => parseInt(byte, 16)))
    return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
  })
  return ticketKey.catch((error) => {
    ticketKey = undefined
    throw error
  })
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const fromBase64url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

export async function newRealtimeTicket(userId: string) {
  const payload = `${userId}.${Date.now() + TICKET_TTL_MS}.${randomToken(12)}`
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await key(), new TextEncoder().encode(payload)))
  return { ticket: `${payload}.${base64url(signature)}`, expiresIn: TICKET_TTL_MS / 1000 }
}

/**
 * The account a ticket was made for, or null when it is forged, expired, used, or the account was suspended or
 * deleted since. `consume` marks it used (when the socket opens); the upgrade check only looks.
 */
export async function realtimeTicketUser(ticket: string, options: { consume: boolean }) {
  const match = ticket.match(/^([0-9A-Za-z]{1,40})\.(\d{13})\.([0-9a-f]{24})\.([A-Za-z0-9_-]{43})$/)
  if (!match) return null
  const [, userId, expiry, , signature] = match
  let valid = false
  try {
    valid = await crypto.subtle.verify(
      'HMAC',
      await key(),
      fromBase64url(signature!),
      new TextEncoder().encode(ticket.slice(0, ticket.lastIndexOf('.'))),
    )
  } catch {
    return null
  }
  const expiresAt = Number(expiry)
  if (!valid || expiresAt < Date.now() || usedTickets.has(signature!)) return null
  if (options.consume) {
    const now = Date.now()
    for (const [used, until] of usedTickets) if (until < now) usedTickets.delete(used)
    usedTickets.set(signature!, expiresAt)
  }
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, userId!) })
  if (!user || user.suspendedAt) {
    log.info('realtime ticket refused', { userId, reason: user ? 'suspended' : 'deleted' })
    return null
  }
  return toPublicUser(user)
}

/** The realtime ticket in a WebSocket upgrade's query string, if any (upgrades have no H3 event to validate with). */
export function realtimeTicketOf(url: string | undefined) {
  if (!url) return null
  try {
    const ticket = new URL(url, 'http://localhost').searchParams.get('ticket')
    return ticket && ticket.length <= 200 ? ticket : null
  } catch {
    return null
  }
}
