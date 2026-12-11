// First: @simplewebauthn/server's certificate code (@peculiar/x509, tsyringe) needs the Reflect metadata polyfill before
// it loads, and only some of the library's modules import it. On Workers, where everything is one bundle, a different
// order stops the Worker from starting.
// oxlint-disable-next-line import/no-unassigned-import -- a polyfill: importing it is the point
import 'reflect-metadata'
import type { H3Event } from 'h3'
import { and, asc, eq, gt } from 'drizzle-orm'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * Passkeys (WebAuthn) with @simplewebauthn/server, which verifies with WebCrypto (`globalThis.crypto`) and pure-JS
 * CBOR/ASN.1, so it runs on Node and Workers alike. A passkey works as the second factor after a password, or on its
 * own ("Sign in with a passkey", discoverable credentials, user verification required). Challenges are stored and used
 * once (`webauthn_challenges`).
 *
 * The relying party is the host the browser is on (the RP ID), and the expected origin is its scheme and host: a base
 * path doesn't change either.
 */

type UserRow = typeof schema.users.$inferSelect
const CHALLENGE_TTL_MS = 5 * 60_000
export const MAX_PASSKEYS = 20

/** What the browser sends back, as @simplewebauthn/browser produces it. Checked in depth by the library. */
const base64url = z
  .string()
  .max(16_384)
  .regex(/^[A-Za-z0-9_-]*$/)
const credentialFields = {
  id: base64url.min(1).max(1400),
  rawId: base64url,
  type: z.literal('public-key'),
  // Only what verification reads; anything else is dropped.
  clientExtensionResults: z
    .object({ credProps: z.object({ rk: z.boolean().optional() }).optional() })
    .catch({})
    .default({}),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional().catch(undefined),
}
export const registrationResponseShape = z.object({
  ...credentialFields,
  response: z.object({
    clientDataJSON: base64url,
    attestationObject: base64url,
    authenticatorData: base64url.optional(),
    transports: z.array(z.string().max(32)).max(10).optional(),
    publicKeyAlgorithm: z.number().int().optional(),
    publicKey: base64url.optional(),
  }),
})
export const authenticationResponseShape = z.object({
  ...credentialFields,
  response: z.object({
    clientDataJSON: base64url,
    authenticatorData: base64url,
    signature: base64url,
    userHandle: base64url.optional(),
  }),
})

const TRANSPORTS = ['ble', 'hybrid', 'internal', 'nfc', 'usb'] as const
/** Stored transports the browser understands (newer ones are kept in the database but not sent back). */
function knownTransports(list: string[] | null) {
  return list?.filter((t): t is AuthenticatorTransport => (TRANSPORTS as readonly string[]).includes(t))
}

/**
 * The RP ID (the host the browser is on) and the origins a ceremony may come from: this request's origin, and
 * NUXT_SITE_URL's when it is the same host (a proxy may hide the scheme the browser used). Origins are scheme and host
 * only, so the base path (NUXT_APP_BASE_URL) never changes them; two workspaces under different paths of one host share
 * an RP ID, but a passkey is only looked up among the accounts of the workspace whose database answered.
 */
export function relyingParty(event: H3Event) {
  const origin = siteOrigin(event)
  const rpId = new URL(origin).hostname
  const origins = new Set([origin])
  const configured = configuredSiteOrigin()
  if (configured && new URL(configured).hostname === rpId) origins.add(configured)
  return { rpId, origins: [...origins] }
}

async function saveChallenge(
  challenge: string,
  purpose: 'register' | 'sign_in' | 'second_factor',
  userId: string | null,
) {
  await db
    .insert(schema.webauthnChallenges)
    .values({ challenge, purpose, userId, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) })
}

/** Uses up a challenge: true once, for the right purpose and account, before it expires. */
function consumeChallenge(purpose: 'register' | 'sign_in' | 'second_factor', userId: string | null) {
  return async (challenge: string) => {
    const c = schema.webauthnChallenges
    const rows = await db
      .delete(c)
      .where(and(eq(c.challenge, challenge), eq(c.purpose, purpose), gt(c.expiresAt, new Date())))
      .returning({ userId: c.userId })
    return rows.length === 1 && (userId === null || rows[0]!.userId === userId)
  }
}

export async function listPasskeys(userId: string): Promise<PasskeyDTO[]> {
  const rows = await db
    .select()
    .from(schema.passkeys)
    .where(eq(schema.passkeys.userId, userId))
    .orderBy(asc(schema.passkeys.createdAt))
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    synced: p.backedUp || p.deviceType === 'multiDevice',
    createdAt: p.createdAt,
    lastUsedAt: p.lastUsedAt,
  }))
}

/** Options for adding a passkey to the signed-in account. Its existing ones are excluded. */
export async function passkeyRegistrationOptions(event: H3Event, user: UserRow) {
  const existing = await db
    .select({ id: schema.passkeys.id, transports: schema.passkeys.transports })
    .from(schema.passkeys)
    .where(eq(schema.passkeys.userId, user.id))
  if (existing.length >= MAX_PASSKEYS)
    throw createError({ status: 409, message: `You can have up to ${MAX_PASSKEYS} passkeys. Remove one first.` })
  const { rpId } = relyingParty(event)
  const options = await generateRegistrationOptions({
    rpName: brandName(await readBranding(), event),
    rpID: rpId,
    userID: new TextEncoder().encode(user.id),
    userName: user.email ?? user.name ?? user.id,
    userDisplayName: displayName(user),
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: knownTransports(p.transports) })),
    // Discoverable, so it can sign in on its own; verified (PIN, fingerprint, face), so it counts as two factors.
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    timeout: CHALLENGE_TTL_MS,
  })
  await saveChallenge(options.challenge, 'register', user.id)
  return options
}

/** Verifies the browser's answer and stores the passkey. */
export async function registerPasskey(event: H3Event, user: UserRow, response: RegistrationResponseJSON, name: string) {
  const { rpId, origins } = relyingParty(event)
  let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: consumeChallenge('register', user.id),
      expectedOrigin: origins,
      expectedRPID: rpId,
      requireUserVerification: true,
    })
  } catch (error) {
    useLogger('passkeys').warn('passkey registration refused', {
      userId: user.id,
      reason: error instanceof Error ? error.message : String(error),
    })
    throw createError({ status: 400, message: 'The passkey could not be verified. Try again.' })
  }
  if (!verification.verified || !verification.registrationInfo)
    throw createError({ status: 400, message: 'The passkey could not be verified. Try again.' })
  const info = verification.registrationInfo
  const [row] = await db
    .insert(schema.passkeys)
    .values({
      id: info.credential.id,
      userId: user.id,
      name,
      publicKey: toBase64url(info.credential.publicKey),
      counter: info.credential.counter,
      transports: info.credential.transports ?? null,
      deviceType: info.credentialDeviceType,
      backedUp: info.credentialBackedUp,
      rpId,
    })
    .onConflictDoNothing()
    .returning()
  if (!row) throw createError({ status: 409, message: 'This passkey is already registered' })
  return row
}

/**
 * Options for using a passkey: any passkey for this site (`sign_in`, the browser offers the ones it has), or one of
 * this account's (`second_factor`).
 */
export async function passkeyAuthenticationOptions(
  event: H3Event,
  purpose: 'sign_in' | 'second_factor',
  userId: string | null,
) {
  const { rpId } = relyingParty(event)
  const allow = userId
    ? await db
        .select({ id: schema.passkeys.id, transports: schema.passkeys.transports })
        .from(schema.passkeys)
        .where(and(eq(schema.passkeys.userId, userId), eq(schema.passkeys.rpId, rpId)))
    : []
  if (purpose === 'second_factor' && !allow.length)
    throw createError({ status: 400, message: 'No passkey for this account works on this address' })
  const options = await generateAuthenticationOptions({
    rpID: rpId,
    allowCredentials: allow.map((p) => ({ id: p.id, transports: knownTransports(p.transports) })),
    userVerification: purpose === 'sign_in' ? 'required' : 'preferred',
    timeout: CHALLENGE_TTL_MS,
  })
  await saveChallenge(options.challenge, purpose, userId)
  return options
}

/**
 * Checks a passkey's answer. For `second_factor` it must belong to `userId`; for `sign_in` it must have verified the
 * person (PIN or biometrics). Resolves to the account and passkey, or null.
 */
export async function verifyPasskey(
  event: H3Event,
  purpose: 'sign_in' | 'second_factor',
  response: AuthenticationResponseJSON,
  userId: string | null,
) {
  const log = useLogger('passkeys')
  const { rpId, origins } = relyingParty(event)
  const passkey = await db.query.passkeys.findFirst({ where: eq(schema.passkeys.id, response.id) })
  if (!passkey || passkey.rpId !== rpId || (userId && passkey.userId !== userId)) {
    log.warn('unknown passkey', { purpose })
    return null
  }
  // A discoverable credential names its account: it must be the passkey's.
  if (
    response.response.userHandle &&
    response.response.userHandle !== toBase64url(new TextEncoder().encode(passkey.userId))
  ) {
    log.warn('passkey user handle mismatch', { purpose })
    return null
  }
  try {
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: consumeChallenge(purpose, userId),
      expectedOrigin: origins,
      expectedRPID: rpId,
      credential: {
        id: passkey.id,
        publicKey: fromBase64url(passkey.publicKey),
        counter: passkey.counter,
        transports: knownTransports(passkey.transports),
      },
      requireUserVerification: purpose === 'sign_in',
    })
    if (!result.verified) return null
    await db
      .update(schema.passkeys)
      .set({
        counter: result.authenticationInfo.newCounter,
        lastUsedAt: new Date(),
        backedUp: result.authenticationInfo.credentialBackedUp,
      })
      .where(eq(schema.passkeys.id, passkey.id))
  } catch (error) {
    log.warn('passkey refused', { purpose, reason: error instanceof Error ? error.message : String(error) })
    return null
  }
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, passkey.userId) })
  return user ? { user, passkey } : null
}
