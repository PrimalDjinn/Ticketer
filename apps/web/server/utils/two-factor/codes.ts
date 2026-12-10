// The cryptography behind two-factor sign-in: authenticator app codes (TOTP, RFC 6238), recovery codes and the signed
// sign-in challenge. WebCrypto only, so it runs on Node and Workers alike. Pure: no auto-imports, so
// tests/two-factor.test.ts can load it directly. The database side is in server/utils/two-factor/accounts.ts.

const encoder = new TextEncoder()

// ---------------------------------------------------------------------------------------------------------------------
// Encodings
// ---------------------------------------------------------------------------------------------------------------------

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** RFC 4648 base32 without padding: how authenticator apps take the secret. */
export function base32Encode(bytes: Uint8Array) {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31]
  return out
}

/** Accepts lower case, spaces and padding. Throws on other characters. */
export function base32Decode(text: string) {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '')
  const out: number[] = []
  let bits = 0
  let value = 0
  for (const char of clean) {
    const index = BASE32.indexOf(char)
    if (index === -1) throw new Error('Invalid base32')
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

export function toBase64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

export function fromBase64url(text: string) {
  const b64 = text.replaceAll('-', '+').replaceAll('_', '/')
  return Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0))
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

/** Compares two strings in time that doesn't depend on where they differ. */
export function constantTimeEqual(a: string, b: string) {
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}

// ---------------------------------------------------------------------------------------------------------------------
// Authenticator app codes (HOTP, RFC 4226; TOTP, RFC 6238): HMAC-SHA-1, 6 digits, 30-second steps
// ---------------------------------------------------------------------------------------------------------------------

export const TOTP_PERIOD = 30
export const TOTP_DIGITS = 6
/** Codes from one step either side are accepted, for clocks that are a little off. */
export const TOTP_WINDOW = 1

/** A new shared secret: 160 bits, as RFC 4226 recommends. */
export function newTotpSecret() {
  return crypto.getRandomValues(new Uint8Array(20))
}

/** The HOTP value for a counter. */
export async function hotp(secret: Uint8Array, counter: number, digits = TOTP_DIGITS) {
  const message = new Uint8Array(8)
  const view = new DataView(message.buffer)
  view.setUint32(0, Math.floor(counter / 2 ** 32))
  view.setUint32(4, counter >>> 0)
  const key = await crypto.subtle.importKey('raw', new Uint8Array(secret), { name: 'HMAC', hash: 'SHA-1' }, false, [
    'sign',
  ])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, message))
  const offset = mac[mac.length - 1]! & 0x0f
  const binary = ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!
  return String(binary % 10 ** digits).padStart(digits, '0')
}

/** The time step a moment falls in. */
export function totpStep(nowMs: number, period = TOTP_PERIOD) {
  return Math.floor(nowMs / 1000 / period)
}

export async function totp(secret: Uint8Array, nowMs: number, digits = TOTP_DIGITS) {
  return hotp(secret, totpStep(nowMs), digits)
}

/**
 * The time step whose code matches, within `TOTP_WINDOW` steps of now, or null. Steps at or before `lastStep` (the last
 * accepted code) never match, so a code works once.
 */
export async function verifyTotp(secret: Uint8Array, code: string, options: { now: number; lastStep?: number | null }) {
  const clean = code.replace(/\s/g, '')
  if (!/^\d{6}$/.test(clean)) return null
  const current = totpStep(options.now)
  let matched: number | null = null
  // Every candidate is computed, so the time taken doesn't tell which one matched.
  for (let step = current - TOTP_WINDOW; step <= current + TOTP_WINDOW; step++) {
    const ok = constantTimeEqual(await hotp(secret, step), clean)
    if (
      ok &&
      matched === null &&
      (options.lastStep === null || options.lastStep === undefined || step > options.lastStep)
    )
      matched = step
  }
  return matched
}

/** The `otpauth://` link that authenticator apps read from the QR code. */
export function otpauthUri(options: { secret: string; issuer: string; account: string }) {
  const issuer = options.issuer.replaceAll(':', '')
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(options.account)}`
  const params = new URLSearchParams({
    secret: options.secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD),
  })
  return `otpauth://totp/${label}?${params}`
}

// ---------------------------------------------------------------------------------------------------------------------
// Recovery codes
// ---------------------------------------------------------------------------------------------------------------------

export const RECOVERY_CODE_COUNT = 10
/** Crockford's base32 alphabet: no i, l, o or u, so codes are easy to read and type. */
const RECOVERY_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'

/** `count` codes like `7k2qd-m9xwe`: 50 random bits each. */
export function newRecoveryCodes(count = RECOVERY_CODE_COUNT) {
  return Array.from({ length: count }, () => {
    const bytes = crypto.getRandomValues(new Uint8Array(10))
    const chars = Array.from(bytes, (b) => RECOVERY_ALPHABET[b & 31]).join('')
    return `${chars.slice(0, 5)}-${chars.slice(5)}`
  })
}

/** What people type, as stored: lower case, no spaces or dashes, look-alike letters read as digits. */
export function normalizeRecoveryCode(input: string) {
  return input.toLowerCase().replace(/[\s-]/g, '').replaceAll('o', '0').replace(/[il]/g, '1')
}

/** Whether the input could be a recovery code (rather than a 6-digit app code). */
export function looksLikeRecoveryCode(input: string) {
  return /^[0-9a-z]{10}$/.test(normalizeRecoveryCode(input))
}

async function hmacKey(secret: Uint8Array) {
  return crypto.subtle.importKey('raw', new Uint8Array(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
}

async function hmac(secret: Uint8Array, message: string) {
  return new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(message)))
}

/**
 * The stored form of a recovery code: HMAC-SHA-256 under a key derived from the app secret, over the account and the
 * code. A copy of the database alone isn't enough to try codes offline, and one account's hashes say nothing about
 * another's.
 */
export async function hashRecoveryCode(code: string, userId: string, key: Uint8Array) {
  return hex(await hmac(key, `recovery-code:${userId}:${normalizeRecoveryCode(code)}`))
}

// ---------------------------------------------------------------------------------------------------------------------
// The sign-in challenge: proof that the password was right, waiting for the second factor
// ---------------------------------------------------------------------------------------------------------------------

/** How long the second step may take. */
export const CHALLENGE_TTL_MS = 10 * 60_000

export interface ChallengePayload {
  /** The account. */
  sub: string
  /**
   * A fingerprint of the account's password and two-factor state: changing the password or resetting two-factor
   * makes outstanding challenges useless.
   */
  stamp: string
  /** How the first step was passed. */
  via: 'password' | 'reset'
  /** Expiry, in milliseconds since the epoch. */
  exp: number
}

/** `<payload>.<signature>`, both base64url. Not a session: it only lets the bearer try a second factor. */
export async function signChallenge(payload: ChallengePayload, key: Uint8Array) {
  const body = toBase64url(encoder.encode(JSON.stringify(payload)))
  return `${body}.${toBase64url(await hmac(key, `two-factor-challenge:${body}`))}`
}

/** The payload of a genuine, unexpired challenge, else null. */
export async function readChallenge(
  token: string,
  key: Uint8Array,
  now = Date.now(),
): Promise<ChallengePayload | null> {
  const [body, signature, extra] = token.split('.')
  if (!body || !signature || extra !== undefined) return null
  const expected = toBase64url(await hmac(key, `two-factor-challenge:${body}`))
  if (!constantTimeEqual(signature, expected)) return null
  try {
    const payload = JSON.parse(new TextDecoder().decode(fromBase64url(body))) as Partial<ChallengePayload>
    if (typeof payload.sub !== 'string' || typeof payload.stamp !== 'string' || typeof payload.exp !== 'number')
      return null
    if (payload.via !== 'password' && payload.via !== 'reset') return null
    if (payload.exp <= now) return null
    return payload as ChallengePayload
  } catch {
    return null
  }
}

/** The fingerprint for `ChallengePayload.stamp`. */
export async function challengeStamp(
  user: { id: string; passwordHash: string | null; twoFactorAt: Date | null },
  key: Uint8Array,
) {
  return hex(
    await hmac(key, `two-factor-stamp:${user.id}:${user.passwordHash ?? ''}:${user.twoFactorAt?.getTime() ?? ''}`),
  ).slice(0, 32)
}
