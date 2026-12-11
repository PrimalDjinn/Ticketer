import type { H3Event } from 'h3'
import { and, count, eq, isNotNull, isNull, lt, or } from 'drizzle-orm'
import { deriveSecret } from 'nuxt/server'
import { z } from 'zod'
import { db, schema } from 'hub:db'
import type { ChallengePayload } from './codes'

/**
 * Two-factor sign-in (docs/use/account.md#two-factor-sign-in): an authenticator app, passkeys and recovery codes. It is
 * on for an account when `users.twoFactorAt` is set, which happens when the first app or passkey is added; removing the
 * last one turns it off. Only accounts with a password can use it: single sign-on accounts rely on their identity
 * provider. The cryptography is in server/utils/two-factor/codes.ts, passkeys in server/utils/passkeys.ts.
 */

type UserRow = typeof schema.users.$inferSelect
const log = useLogger('two-factor')

/** Security changes need the password (or a sign-in) on this device within this long. */
export const REAUTH_WINDOW_MS = 15 * 60_000

const keys = new Map<string, Promise<Uint8Array>>()
function derivedKey(purpose: string) {
  let key = keys.get(purpose)
  if (!key) {
    // The label keeps the project's former name: changing it would change the derived key.
    key = deriveSecret(`ticketer:${purpose}`).then(
      (hex) => new Uint8Array(hex.match(/../g)!.map((byte) => parseInt(byte, 16))),
    )
    key.catch(() => keys.delete(purpose))
    keys.set(purpose, key)
  }
  return key
}

// ---------------------------------------------------------------------------------------------------------------------
// Who it applies to, and the team requirement
// ---------------------------------------------------------------------------------------------------------------------

/** Registered accounts that sign in with a password. */
export function canUseTwoFactor(user: Pick<UserRow, 'isGuest' | 'passwordHash' | 'botAppId'>) {
  return !user.isGuest && !user.botAppId && !!user.passwordHash
}

export const twoFactorSettingsShape = z.object({ required: z.boolean().default(false) })

// Read on every request by team members without two-factor, so kept for a short while per process or isolate.
let requiredCache: { value: boolean; at: number } | null = null
const REQUIRED_CACHE_MS = 15_000

/** Whether an admin requires two-factor sign-in for the team. */
export async function twoFactorRequired() {
  if (requiredCache && Date.now() - requiredCache.at < REQUIRED_CACHE_MS) return requiredCache.value
  const value = (await getSetting('twoFactor', twoFactorSettingsShape))?.required ?? false
  requiredCache = { value, at: Date.now() }
  return value
}

export async function setTwoFactorRequired(required: boolean) {
  await setSetting('twoFactor', { required })
  requiredCache = { value: required, at: Date.now() }
}

/** The requirement applies to team members (admins, members, viewers) who sign in with a password. */
export function requirementApplies(user: Pick<UserRow, 'isGuest' | 'passwordHash' | 'botAppId' | 'role'>) {
  return canUseTwoFactor(user) && isInternal(user)
}

/** Whether this account must set up two-factor before using the app. */
export async function mustSetUpTwoFactor(
  user: Pick<UserRow, 'isGuest' | 'passwordHash' | 'botAppId' | 'role' | 'twoFactorAt'>,
) {
  return !user.twoFactorAt && requirementApplies(user) && (await twoFactorRequired())
}

/** Team members who would be sent to set it up if the requirement were on. */
export async function teamWithoutTwoFactor() {
  const u = schema.users
  const [row] = await db
    .select({ value: count() })
    .from(u)
    .where(
      and(
        eq(u.isGuest, false),
        isNull(u.botAppId),
        isNotNull(u.passwordHash),
        isNull(u.twoFactorAt),
        isNull(u.suspendedAt),
        or(eq(u.role, 'admin'), eq(u.role, 'member'), eq(u.role, 'viewer')),
      ),
    )
  return row?.value ?? 0
}

// ---------------------------------------------------------------------------------------------------------------------
// Recent verification ("confirm your password" before security changes)
// ---------------------------------------------------------------------------------------------------------------------

/** Records that the person proved who they are on this device just now. */
export async function markSessionVerified(sid: string | null) {
  if (sid) await db.update(schema.sessions).set({ verifiedAt: new Date() }).where(eq(schema.sessions.id, sid))
}

/**
 * Security changes (two-factor, passkeys) need a sign-in or a password confirmation on this device in the last
 * `REAUTH_WINDOW_MS`, so a browser left signed in isn't enough to take over the account. 403 `reauth_required` otherwise:
 * the page asks for the password (POST /api/account/security/confirm) and tries again.
 */
export async function requireRecentVerification(event: H3Event) {
  const sid = await currentSessionId(event)
  const row = sid
    ? await db.query.sessions.findFirst({ where: eq(schema.sessions.id, sid), columns: { verifiedAt: true } })
    : null
  if (!row?.verifiedAt || Date.now() - row.verifiedAt.getTime() > REAUTH_WINDOW_MS) {
    throw createError({ status: 403, message: 'Confirm your password to continue', data: { code: 'reauth_required' } })
  }
}

/** The signed-in account, which must be able to use two-factor sign-in. */
export async function requireTwoFactorAccount(event: H3Event) {
  const session = await requireMember(event)
  if (event.context.apiUser)
    throw createError({
      status: 403,
      message: 'Two-factor sign-in is managed in the browser, not with an access token',
    })
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, session.id) })
  if (!user) throw createError({ status: 401, message: 'Please sign in to continue' })
  if (!canUseTwoFactor(user))
    throw createError({
      status: 400,
      message: 'You sign in without a password here; your identity provider protects your account',
    })
  return user
}

// ---------------------------------------------------------------------------------------------------------------------
// Turning it on and off
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Called after an app or passkey is added. The first one turns two-factor on and returns new recovery codes (shown
 * once); later ones return null.
 */
export async function turnOnTwoFactor(event: H3Event, user: UserRow, method: 'authenticator' | 'passkey') {
  const [turnedOn] = await db
    .update(schema.users)
    .set({ twoFactorAt: new Date() })
    .where(and(eq(schema.users.id, user.id), isNull(schema.users.twoFactorAt)))
    .returning()
  if (!turnedOn) return null
  const codes = await replaceRecoveryCodes(user.id)
  log.info('two-factor turned on', { userId: user.id, method })
  await audit(event, 'account.two_factor_enabled', userTarget(user), { method })
  return codes
}

/**
 * Called after an app or passkey is removed: with neither left, two-factor goes off, the recovery codes go, and the
 * person is told by email.
 */
export async function turnOffIfNoneLeft(event: H3Event, user: UserRow) {
  if (await hasSecondFactor(user.id)) return false
  await db.update(schema.users).set({ twoFactorAt: null }).where(eq(schema.users.id, user.id))
  await db.delete(schema.recoveryCodes).where(eq(schema.recoveryCodes.userId, user.id))
  log.info('two-factor turned off', { userId: user.id })
  await audit(event, 'account.two_factor_disabled', userTarget(user))
  notifyAccount(event, user, 'two_factor_off')
  return true
}

/** Refuses removing the last second factor while the team requires one. */
export async function assertMayRemoveLastFactor(user: UserRow, removing: 'authenticator' | 'passkey') {
  if (!(await mustKeepTwoFactor(user))) return
  const totp = await confirmedAuthenticator(user.id)
  const passkeys = await passkeyCount(user.id)
  const left = (totp && removing !== 'authenticator' ? 1 : 0) + passkeys - (removing === 'passkey' ? 1 : 0)
  if (left < 1)
    throw createError({
      status: 409,
      message: 'Your team requires two-factor sign-in. Add another passkey or an authenticator app first.',
    })
}

async function mustKeepTwoFactor(user: UserRow) {
  return requirementApplies(user) && (await twoFactorRequired())
}

async function hasSecondFactor(userId: string) {
  return !!(await confirmedAuthenticator(userId)) || (await passkeyCount(userId)) > 0
}

async function confirmedAuthenticator(userId: string) {
  return db.query.totpAuthenticators.findFirst({
    where: and(eq(schema.totpAuthenticators.userId, userId), isNotNull(schema.totpAuthenticators.confirmedAt)),
  })
}

async function passkeyCount(userId: string) {
  const [row] = await db.select({ value: count() }).from(schema.passkeys).where(eq(schema.passkeys.userId, userId))
  return row?.value ?? 0
}

/** An admin's reset: the app, passkeys and recovery codes go, and the person can sign in with their password alone. */
export async function resetTwoFactor(userId: string) {
  const removed = {
    authenticator: !!(await confirmedAuthenticator(userId)),
    passkeys: await passkeyCount(userId),
  }
  await db.delete(schema.totpAuthenticators).where(eq(schema.totpAuthenticators.userId, userId))
  await db.delete(schema.passkeys).where(eq(schema.passkeys.userId, userId))
  await db.delete(schema.recoveryCodes).where(eq(schema.recoveryCodes.userId, userId))
  await db.update(schema.users).set({ twoFactorAt: null }).where(eq(schema.users.id, userId))
  return removed
}

/** Account > Security. */
export async function securityOverview(user: UserRow): Promise<SecurityDTO> {
  const available = canUseTwoFactor(user)
  if (!available) {
    return {
      available,
      enabled: false,
      enabledAt: null,
      authenticator: { enabled: false, addedAt: null },
      recoveryCodes: { remaining: 0, createdAt: null },
      passkeys: [],
      required: false,
    }
  }
  const [totp, codes, passkeys, required] = await Promise.all([
    confirmedAuthenticator(user.id),
    db
      .select({ remaining: count(), createdAt: schema.recoveryCodes.createdAt })
      .from(schema.recoveryCodes)
      .where(and(eq(schema.recoveryCodes.userId, user.id), isNull(schema.recoveryCodes.usedAt))),
    listPasskeys(user.id),
    mustKeepTwoFactor(user),
  ])
  return {
    available,
    enabled: !!user.twoFactorAt,
    enabledAt: user.twoFactorAt,
    authenticator: { enabled: !!totp, addedAt: totp?.confirmedAt ?? null },
    recoveryCodes: {
      remaining: codes[0]?.remaining ?? 0,
      createdAt: codes[0]?.remaining ? (codes[0].createdAt ?? null) : null,
    },
    passkeys,
    required,
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Authenticator app
// ---------------------------------------------------------------------------------------------------------------------

/** Starts (or restarts) setting up an app: a new secret, not active until a code from it is confirmed. */
export async function startAuthenticatorSetup(event: H3Event, user: UserRow) {
  if (await confirmedAuthenticator(user.id))
    throw createError({
      status: 409,
      message: 'An authenticator app is already set up. Remove it first to switch apps.',
    })
  const secret = base32Encode(newTotpSecret())
  const stored = await encryptSecret(secret)
  await db
    .insert(schema.totpAuthenticators)
    .values({ userId: user.id, secret: stored })
    .onConflictDoUpdate({
      target: schema.totpAuthenticators.userId,
      set: { secret: stored, confirmedAt: null, lastStep: null, createdAt: new Date() },
    })
  const issuer = brandName(await readBranding(), event)
  return { secret, uri: otpauthUri({ secret, issuer, account: user.email ?? user.name ?? user.id }) }
}

/** Checks a code against the app being set up; the first right one makes it active. */
export async function confirmAuthenticatorSetup(user: UserRow, code: string) {
  const row = await db.query.totpAuthenticators.findFirst({ where: eq(schema.totpAuthenticators.userId, user.id) })
  if (!row || row.confirmedAt) throw createError({ status: 409, message: 'Start setting up the app again' })
  // Unconfirmed secrets are good for an hour.
  if (Date.now() - row.createdAt.getTime() > 60 * 60_000)
    throw createError({ status: 409, message: 'This setup expired. Start again.' })
  const step = await matchCode(row, code)
  if (step === null) return false
  const confirmed = await db
    .update(schema.totpAuthenticators)
    .set({ confirmedAt: new Date(), lastStep: step })
    .where(and(eq(schema.totpAuthenticators.userId, user.id), isNull(schema.totpAuthenticators.confirmedAt)))
    .returning({ userId: schema.totpAuthenticators.userId })
  return confirmed.length > 0
}

async function matchCode(row: typeof schema.totpAuthenticators.$inferSelect, code: string, lastStep?: number | null) {
  const secret = await decryptSecret(row.secret)
  if (!secret) {
    log.error('an authenticator secret could not be decrypted; was NUXT_APP_SECRET changed?', { userId: row.userId })
    return null
  }
  return verifyTotp(base32Decode(secret), code, { now: Date.now(), lastStep })
}

/**
 * A code from the person's app at sign-in. `reused`: right, but already accepted once (the step is recorded with a
 * conditional update, so two requests racing with one code can't both pass).
 */
export async function checkAuthenticatorCode(userId: string, code: string): Promise<'ok' | 'wrong' | 'reused'> {
  const row = await confirmedAuthenticator(userId)
  if (!row) return 'wrong'
  const step = await matchCode(row, code, row.lastStep)
  if (step === null) return (await matchCode(row, code)) === null ? 'wrong' : 'reused'
  const claimed = await db
    .update(schema.totpAuthenticators)
    .set({ lastStep: step })
    .where(
      and(
        eq(schema.totpAuthenticators.userId, userId),
        or(isNull(schema.totpAuthenticators.lastStep), lt(schema.totpAuthenticators.lastStep, step)),
      ),
    )
    .returning({ userId: schema.totpAuthenticators.userId })
  return claimed.length ? 'ok' : 'reused'
}

export async function removeAuthenticator(userId: string) {
  const rows = await db
    .delete(schema.totpAuthenticators)
    .where(eq(schema.totpAuthenticators.userId, userId))
    .returning({ confirmedAt: schema.totpAuthenticators.confirmedAt })
  return rows.some((r) => r.confirmedAt)
}

// ---------------------------------------------------------------------------------------------------------------------
// Recovery codes
// ---------------------------------------------------------------------------------------------------------------------

/** New codes replace any old ones. Returned once, in plain text; only their hashes are kept. */
export async function replaceRecoveryCodes(userId: string) {
  const codes = newRecoveryCodes()
  const key = await derivedKey('recovery-codes')
  const rows = await Promise.all(
    codes.map(async (code) => ({ userId, codeHash: await hashRecoveryCode(code, userId, key) })),
  )
  await db.delete(schema.recoveryCodes).where(eq(schema.recoveryCodes.userId, userId))
  await db.insert(schema.recoveryCodes).values(rows)
  return codes
}

/** Uses up a recovery code. Resolves to the number left, or null when the code is wrong or was used. */
export async function useRecoveryCode(userId: string, code: string) {
  const hash = await hashRecoveryCode(code, userId, await derivedKey('recovery-codes'))
  const used = await db
    .update(schema.recoveryCodes)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(schema.recoveryCodes.userId, userId),
        eq(schema.recoveryCodes.codeHash, hash),
        isNull(schema.recoveryCodes.usedAt),
      ),
    )
    .returning({ id: schema.recoveryCodes.id })
  if (!used.length) return null
  const [left] = await db
    .select({ value: count() })
    .from(schema.recoveryCodes)
    .where(and(eq(schema.recoveryCodes.userId, userId), isNull(schema.recoveryCodes.usedAt)))
  return left?.value ?? 0
}

// ---------------------------------------------------------------------------------------------------------------------
// The sign-in challenge
// ---------------------------------------------------------------------------------------------------------------------

/** After a right password (or a reset) on an account with two-factor: what the second step needs. */
export async function twoFactorChallenge(user: UserRow, via: ChallengePayload['via']): Promise<TwoFactorChallenge> {
  const key = await derivedKey('two-factor-challenge')
  const expiresAt = Date.now() + CHALLENGE_TTL_MS
  const token = await signChallenge({ sub: user.id, stamp: await challengeStamp(user, key), via, exp: expiresAt }, key)
  const [totp, passkeys, codes] = await Promise.all([
    confirmedAuthenticator(user.id),
    passkeyCount(user.id),
    db
      .select({ value: count() })
      .from(schema.recoveryCodes)
      .where(and(eq(schema.recoveryCodes.userId, user.id), isNull(schema.recoveryCodes.usedAt))),
  ])
  return {
    token,
    expiresAt,
    methods: { authenticator: !!totp, passkey: passkeys > 0, recoveryCode: (codes[0]?.value ?? 0) > 0 },
  }
}

/**
 * The account a challenge was issued for, or a 400 when it is forged, expired, or out of date (the password changed or
 * two-factor was reset since).
 */
export async function redeemChallenge(token: string) {
  const key = await derivedKey('two-factor-challenge')
  const payload = await readChallenge(token, key)
  const user = payload ? await db.query.users.findFirst({ where: eq(schema.users.id, payload.sub) }) : null
  if (!payload || !user || !user.twoFactorAt || payload.stamp !== (await challengeStamp(user, key))) {
    throw createError({
      status: 400,
      message: 'This sign-in expired. Start again.',
      data: { code: 'challenge_expired' },
    })
  }
  if (user.suspendedAt) throw suspendedError()
  return { user, via: payload.via }
}

// ---------------------------------------------------------------------------------------------------------------------
// Email notices
// ---------------------------------------------------------------------------------------------------------------------

export type SecurityNotice = 'two_factor_off' | 'two_factor_reset' | 'passkey_added' | 'recovery_code_used'

/** Tells the person about a security change by email, without delaying the response. */
export function notifyAccount(
  event: H3Event,
  user: Pick<UserRow, 'id' | 'email' | 'name'>,
  kind: SecurityNotice,
  detail?: string,
) {
  if (!user.email) return
  const to = user.email
  event.waitUntil(
    (async () => {
      const brand = brandName(await readBranding(), event)
      const account = `${brand} account (${user.name ?? to})`
      const notices: Record<SecurityNotice, { subject: string; lines: string[] }> = {
        two_factor_off: {
          subject: `Two-factor sign-in was turned off for your ${brand} account`,
          lines: [
            `Two-factor sign-in is now off for your ${account}: your password alone signs you in.`,
            'If you didn’t do this, change your password and contact an admin of your team right away.',
          ],
        },
        two_factor_reset: {
          subject: `An admin reset two-factor sign-in for your ${brand} account`,
          lines: [
            `An admin removed the authenticator app, passkeys and recovery codes from your ${account}. Your password alone signs you in now.`,
            'Set up two-factor sign-in again on the Account page. If you didn’t ask for this, contact an admin of your team right away.',
          ],
        },
        passkey_added: {
          subject: `A passkey was added to your ${brand} account`,
          lines: [
            `A passkey${detail ? ` named “${detail}”` : ''} was added to your ${account}. It can sign you in without a password.`,
            'If you didn’t do this, remove it on the Account page, change your password and contact an admin of your team.',
          ],
        },
        recovery_code_used: {
          subject: `A recovery code was used to sign in to your ${brand} account`,
          lines: [
            `Someone signed in to your ${account} with a recovery code. ${detail ?? ''}`.trim(),
            'If it wasn’t you, change your password and make new recovery codes on the Account page right away.',
          ],
        },
      }
      const notice = notices[kind]
      const mail = await accountNoticeMail(
        notice.subject,
        notice.lines,
        'You get this email because it is the address of the account.',
      )
      await sendMail(event, { to, subject: notice.subject, ...mail })
    })().catch((error) =>
      log.error('security notice failed', { kind, error: error instanceof Error ? error.message : String(error) }),
    ),
  )
}

export function userTarget(user: Pick<UserRow, 'id' | 'email' | 'name' | 'displayName' | 'isGuest'>) {
  return { type: 'user', id: user.id, name: user.email ?? displayName(user) }
}

/** Daily housekeeping: WebAuthn challenges nobody answered, and app setups nobody finished. */
export async function pruneTwoFactor() {
  await db.delete(schema.webauthnChallenges).where(lt(schema.webauthnChallenges.expiresAt, new Date()))
  await db
    .delete(schema.totpAuthenticators)
    .where(
      and(
        isNull(schema.totpAuthenticators.confirmedAt),
        lt(schema.totpAuthenticators.createdAt, new Date(Date.now() - 86_400_000)),
      ),
    )
}
