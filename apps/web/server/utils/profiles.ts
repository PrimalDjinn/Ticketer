import type { H3Event } from 'h3'
import { and, eq, gt, inArray, isNull, ne } from 'drizzle-orm'
import { blob } from 'hub:blob'
import { db, schema } from 'hub:db'

/**
 * Profile changes people make on the Account page, and the account actions admins take on the People page:
 * username, email (confirmed by a link to the new address), profile pictures, password-reset links and suspension.
 */

const log = useLogger('account')

type UserRow = typeof schema.users.$inferSelect

/** How long the confirmation link for a new email address works. */
export const EMAIL_CHANGE_TTL_HOURS = 24

// ---------------------------------------------------------------------------------------------------------------------
// Username
// ---------------------------------------------------------------------------------------------------------------------

/** A few changes a day: usernames are how people @mention each other, so they shouldn't churn. */
const USERNAME_CHANGES = { limit: 5, windowMs: 24 * 60 * 60_000 }

export async function changeUsername(event: H3Event, user: UserRow, username: string) {
  if (username === user.name) return
  await enforceRateLimit(event, `username:${user.id}`, USERNAME_CHANGES.limit, USERNAME_CHANGES.windowMs, 'username changes')
  const taken = await db.query.users.findFirst({ where: and(eq(schema.users.name, username), ne(schema.users.id, user.id)), columns: { id: true } })
  if (taken) throw createError({ status: 409, message: 'That username is taken' })
  try {
    await db.update(schema.users).set({ name: username }).where(eq(schema.users.id, user.id))
  } catch (error) {
    // Someone took it between the check and the update (the column is unique).
    if (String(error).includes('UNIQUE')) throw createError({ status: 409, message: 'That username is taken' })
    throw error
  }
  log.info('username changed', { userId: user.id })
  await audit(event, 'account.username_changed', { type: 'user', id: user.id, name: user.email ?? displayName(user) }, { changed: ['username'] })
}

// ---------------------------------------------------------------------------------------------------------------------
// Email address
// ---------------------------------------------------------------------------------------------------------------------

/** Why this account can't change its email here, or null. */
export async function emailChangeBlocker(event: H3Event, user: Pick<UserRow, 'passwordHash' | 'role' | 'isGuest'>) {
  if (!user.passwordHash) return 'Your email address comes from the way you sign in (single sign-on or another app). Change it there.'
  const oidc = await oidcConfig(event)
  if (oidc.only && !(user.role === 'admin' && !user.isGuest)) return `Your email address is managed by ${oidc.name}. Change it there.`
  return null
}

async function emailTaken(email: string, exceptUserId: string) {
  return !!(await db.query.users.findFirst({ where: and(eq(schema.users.email, email), ne(schema.users.id, exceptUserId)), columns: { id: true } }))
}

/** The new address waiting for confirmation, if any. */
export async function pendingEmailChange(userId: string) {
  const row = await db.query.emailChanges.findFirst({
    where: and(eq(schema.emailChanges.userId, userId), isNull(schema.emailChanges.usedAt), gt(schema.emailChanges.expiresAt, new Date())),
    columns: { email: true },
  })
  return row?.email ?? null
}

/**
 * Starts an email change: the link goes to the new address and the account keeps its current address until it is
 * opened. Only the newest request counts.
 */
export async function requestEmailChange(event: H3Event, user: UserRow, email: string) {
  if (email === user.email) throw createError({ status: 400, message: 'That is already your email address' })
  if (await emailTaken(email, user.id)) throw createError({ status: 409, message: 'That email is already registered' })
  await enforceRateLimit(event, `email-change:${user.id}`, 5, 60 * 60_000, 'email change requests')
  await db.delete(schema.emailChanges).where(eq(schema.emailChanges.userId, user.id))
  const token = randomToken()
  await db.insert(schema.emailChanges).values({
    userId: user.id,
    email,
    tokenHash: await sha256(token),
    expiresAt: new Date(Date.now() + EMAIL_CHANGE_TTL_HOURS * 60 * 60_000),
  })
  const link = publicUrl(event, `/auth/confirm-email/${token}`)
  const brand = brandName(await readBranding(), event)
  const sent = await sendMail(event, { to: email, subject: `Confirm your new ${brand} email address`, ...(await emailChangeMail(link, EMAIL_CHANGE_TTL_HOURS)) }).catch((error) => {
    log.error('email change mail failed', error instanceof Error ? error.message : error)
    return false
  })
  log.info('email change requested', { userId: user.id, sent })
  return { sent }
}

export async function cancelEmailChange(userId: string) {
  await db.delete(schema.emailChanges).where(eq(schema.emailChanges.userId, userId))
}

/** Applies a confirmed email change and tells the old address. Returns the updated account. */
export async function confirmEmailChange(event: H3Event, token: string) {
  const change = await db.query.emailChanges.findFirst({
    where: and(eq(schema.emailChanges.tokenHash, await sha256(token)), isNull(schema.emailChanges.usedAt), gt(schema.emailChanges.expiresAt, new Date())),
  })
  if (!change) throw createError({ status: 400, message: 'This link is invalid or has expired. Ask for a new one on the Account page.' })
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, change.userId) })
  if (!user || user.isGuest) throw createError({ status: 400, message: 'This link is invalid or has expired' })
  if (user.suspendedAt) throw suspendedError()
  if (await emailTaken(change.email, user.id)) throw createError({ status: 409, message: 'Another account uses that email address now' })

  const claimed = await db
    .update(schema.emailChanges)
    .set({ usedAt: new Date() })
    .where(and(eq(schema.emailChanges.id, change.id), isNull(schema.emailChanges.usedAt)))
    .returning({ id: schema.emailChanges.id })
  if (!claimed.length) throw createError({ status: 400, message: 'This link was already used' })

  const [updated] = await db.update(schema.users).set({ email: change.email }).where(eq(schema.users.id, user.id)).returning()
  await db.delete(schema.emailChanges).where(and(eq(schema.emailChanges.userId, user.id), ne(schema.emailChanges.id, change.id)))
  // Reset links went to the old address.
  await db.delete(schema.passwordResets).where(eq(schema.passwordResets.userId, user.id))
  log.info('email changed', { userId: user.id })

  if (user.email) {
    const brand = brandName(await readBranding(), event)
    const notice = await accountNoticeMail(
      `Your ${brand} email address changed`,
      [
        `The email address of your ${brand} account (${user.name}) is now ${change.email}. This address no longer receives its mail.`,
        'If you didn’t make this change, contact an admin of your team right away.',
      ],
      'You get this email because it was the address of the account.',
    )
    event.waitUntil(
      sendMail(event, { to: user.email, subject: `Your ${brand} email address changed`, ...notice })
        .then(() => {})
        .catch((error) => log.error('email change notice failed', error instanceof Error ? error.message : error)),
    )
  }
  return updated!
}

// ---------------------------------------------------------------------------------------------------------------------
// Password reset links
// ---------------------------------------------------------------------------------------------------------------------

/** Emails a one-hour password reset link. Resolves to whether the mail was handed to a transport. */
export async function sendPasswordReset(event: H3Event, user: Pick<UserRow, 'id' | 'email'>) {
  if (!user.email) return false
  const token = randomToken()
  await db.insert(schema.passwordResets).values({ userId: user.id, tokenHash: await sha256(token), expiresAt: new Date(Date.now() + 60 * 60 * 1000) })
  const link = publicUrl(event, `/auth/reset/${token}`)
  return sendMail(event, { to: user.email, subject: `Reset your ${brandName(await readBranding(), event)} password`, ...(await passwordResetMail(link)) })
}

// ---------------------------------------------------------------------------------------------------------------------
// Profile pictures
// ---------------------------------------------------------------------------------------------------------------------

const AVATAR_EXTENSIONS: Record<(typeof AVATAR_TYPES)[number], string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/** The image type from the file's first bytes, so a renamed HTML or SVG file can't pass as a picture. */
export function sniffImageType(bytes: Uint8Array): (typeof AVATAR_TYPES)[number] | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b)
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp'
  return null
}

/** Stores a new profile picture (PNG, JPEG or WebP, at most 2 MB) and removes the old one. */
export async function setAvatar(user: Pick<UserRow, 'id' | 'avatarKey'>, file: File) {
  if (file.size > AVATAR_MAX_BYTES) throw createError({ status: 413, message: 'Use a picture of at most 2 MB' })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = sniffImageType(bytes.subarray(0, 16))
  if (!type) throw createError({ status: 415, message: 'Use a PNG, JPEG or WebP picture' })
  const key = await putBlob(`avatars/${randomToken(16)}.${AVATAR_EXTENSIONS[type]}`, bytes, { contentType: type })
  try {
    await db.update(schema.users).set({ avatarKey: key }).where(eq(schema.users.id, user.id))
  } catch (error) {
    await blob.del(key).catch(() => {})
    throw error
  }
  if (user.avatarKey) await deleteBlobs([user.avatarKey])
  return key
}

export async function removeAvatar(user: Pick<UserRow, 'id' | 'avatarKey'>) {
  if (!user.avatarKey) return
  await db.update(schema.users).set({ avatarKey: null }).where(eq(schema.users.id, user.id))
  await deleteBlobs([user.avatarKey])
}

// ---------------------------------------------------------------------------------------------------------------------
// Suspension
// ---------------------------------------------------------------------------------------------------------------------

/** Admins who can still sign in, other than `exceptId`. */
async function otherActiveAdmin(exceptId: string) {
  return db.query.users.findFirst({
    where: and(eq(schema.users.role, 'admin'), eq(schema.users.isGuest, false), isNull(schema.users.suspendedAt), ne(schema.users.id, exceptId)),
    columns: { id: true },
  })
}

/** Why `target` can't be suspended by `adminId`, or null. */
export async function suspensionBlocker(target: Pick<UserRow, 'id' | 'role' | 'isGuest'>, adminId: string) {
  if (target.id === adminId) return 'You can’t suspend yourself'
  if (target.role === 'admin' && !target.isGuest && !(await otherActiveAdmin(target.id))) return 'This is the only admin who can sign in. Make someone else an admin first.'
  return null
}

/**
 * Suspends an account: it can't sign in by any method, its browser sessions end now and its access tokens stop
 * working (they are refused while it's suspended). Everything it wrote stays.
 */
export async function suspendUser(target: UserRow, adminId: string) {
  if (target.isGuest || target.botAppId) throw createError({ status: 404, message: 'User not found' })
  const blocker = await suspensionBlocker(target, adminId)
  if (blocker) throw createError({ status: 409, message: blocker })
  if (target.suspendedAt) return target
  const [updated] = await db.update(schema.users).set({ suspendedAt: new Date(), suspendedById: adminId }).where(eq(schema.users.id, target.id)).returning()
  const sessions = await revokeSessions(target.id)
  // The app's tokens are refused while suspended anyway; ending them also stops pushes to their phones.
  await revokeAppGrants(target.id)
  // Pending links would otherwise still sign them in or change their account.
  await db.delete(schema.passwordResets).where(eq(schema.passwordResets.userId, target.id))
  await db.delete(schema.loginLinks).where(eq(schema.loginLinks.userId, target.id))
  await db.delete(schema.emailChanges).where(eq(schema.emailChanges.userId, target.id))
  log.info('account suspended', { userId: target.id, by: adminId, sessions })
  return updated!
}

/**
 * A suspended person's open support work goes back to the team's unassigned queue, because customers are waiting on it
 * (as Zendesk and Freshdesk do when an agent leaves). Tasks stay assigned: they show the assignee as suspended until
 * someone reassigns them.
 */
export async function releaseSupportWork(event: H3Event, userId: string) {
  const tickets = await db
    .update(schema.tickets)
    .set({ assigneeId: null, updatedAt: new Date() })
    .where(and(eq(schema.tickets.assigneeId, userId), inArray(schema.tickets.status, ['Open', 'Pending'])))
    .returning()
  for (const ticket of tickets) await broadcastTicket(event, ticket, 'ticket.updated')
  const conversations = await db
    .update(schema.conversations)
    .set({ assigneeId: null })
    .where(and(eq(schema.conversations.assigneeId, userId), eq(schema.conversations.status, 'open')))
    .returning()
  for (const conversation of conversations) await broadcastConversation(event, conversation)
  return { tickets: tickets.length, conversations: conversations.length }
}

export async function reactivateUser(target: UserRow, adminId: string) {
  if (!target.suspendedAt) return target
  const [updated] = await db.update(schema.users).set({ suspendedAt: null, suspendedById: null }).where(eq(schema.users.id, target.id)).returning()
  log.info('account reactivated', { userId: target.id, by: adminId })
  return updated!
}

/** At least one admin who can sign in must remain when `userId` stops being an admin (role change). */
export async function keepsAnActiveAdmin(userId: string) {
  return !!(await otherActiveAdmin(userId))
}
