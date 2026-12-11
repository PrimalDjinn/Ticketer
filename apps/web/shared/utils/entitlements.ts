// Managed mode (apps/docs/guide/managed-mode.md): the plan a hosted workspace is on, signed by the hosting service's
// control plane. Pure functions only (WebCrypto and zod), so they run on Node, Workers and in `node --test`.
// Self-hosted instances never use any of this: `selfHostedEntitlements` has no limits and every feature on.
import { z } from 'zod'
import { isSchedule, SCHEDULES } from './scheduled-tasks'

/** Limits a plan can set. Absent or null = no limit. */
export const PLAN_LIMIT_NAMES = [
  'seats',
  'viewers',
  'monitors',
  'aiCredits',
  'storageBytes',
  'alertChannels',
  'automations',
] as const
export type PlanLimitName = (typeof PLAN_LIMIT_NAMES)[number]

/** One AI credit is this many tokens (input plus output). */
export const AI_TOKENS_PER_CREDIT = 1000

/** After `exp`, a validly signed document keeps applying for this long while the control plane renews it. */
export const ENTITLEMENTS_GRACE_SECONDS = 7 * 24 * 60 * 60

/** Clock skew allowed for `iat` (and `nbf`-like checks) between the control plane and the workspace. */
const CLOCK_SKEW_SECONDS = 5 * 60

/**
 * JWS `typ` header values: one per kind of signed document, so one can never be replayed as the other. They keep the
 * project's former name ("ticketer") on purpose: control planes already sign with them.
 */
export const ENTITLEMENTS_TYP = 'ticketer-entitlements+jws'
export const OWNER_BOOTSTRAP_TYP = 'ticketer-owner-bootstrap+jws'
/** Short-lived calls from the control plane to `/api/managed/*` (usage, scheduled runs); `aud` says which. */
export const CONTROL_TYP = 'ticketer-control+jws'

/**
 * Limits used when the plan can't be verified (no document, a bad signature, another workspace's document, or expired
 * past the grace period). Nothing is taken away: existing people, monitors and files keep working; only adding beyond
 * these is refused until a valid document arrives.
 */
export const UNVERIFIED_LIMITS: Record<PlanLimitName, number> & { monitorMinIntervalSec: number } = {
  seats: 3,
  viewers: 3,
  monitors: 3,
  monitorMinIntervalSec: 300,
  aiCredits: 0,
  storageBytes: 1024 * 1024 * 1024,
  alertChannels: 1,
  automations: 3,
}

const limit = z.number().int().min(0).nullable().optional()

/** The signed payload (see the docs for the full contract). Unknown fields are ignored, so new ones can be added. */
export const entitlementsPayloadShape = z.object({
  /** Must equal NUXT_WORKSPACE_ID. */
  workspaceId: z.string().min(1).max(128),
  plan: z.object({ id: z.string().min(1).max(64), name: z.string().min(1).max(64) }),
  limits: z
    .object({
      /** Admins and members, together. */
      seats: limit,
      viewers: limit,
      monitors: limit,
      /** The shortest check interval a monitor may use, in seconds. */
      monitorMinIntervalSec: limit,
      /** AI credits per calendar month (UTC); one credit is AI_TOKENS_PER_CREDIT tokens. */
      aiCreditsPerMonth: limit,
      /** Bytes of attachments stored. */
      storageBytes: limit,
      alertChannels: limit,
      automations: limit,
    })
    .default({}),
  /** Feature flags, e.g. `customDomain`, `byoAiKey`. Absent = off. */
  features: z.record(z.string(), z.boolean()).default({}),
  /** Seconds since the epoch. */
  iat: z.number().int().positive(),
  exp: z.number().int().positive(),
})
export type EntitlementsPayload = z.output<typeof entitlementsPayloadShape>

/** Signed by the control plane to create (or recover) the workspace owner. Valid for at most 15 minutes. */
export const ownerBootstrapPayloadShape = z.object({
  workspaceId: z.string().min(1).max(128),
  /** Unique per token: a token is accepted once. */
  jti: z.string().min(16).max(128),
  email: z.email().transform((v) => v.trim().toLowerCase()),
  /** Username to use when the account is created (3-30 letters, digits or _); derived from the email when absent. */
  username: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_]{3,30}$/)
    .optional(),
  /** Shown name when the account is created. */
  displayName: z.string().trim().min(1).max(200).optional(),
  iat: z.number().int().positive(),
  exp: z.number().int().positive(),
})
export type OwnerBootstrapPayload = z.output<typeof ownerBootstrapPayloadShape>
export const OWNER_BOOTSTRAP_MAX_TTL_SECONDS = 15 * 60

/** What a control token may be used for: one endpoint each. */
export const CONTROL_AUDIENCES = ['usage', 'cron', 'export'] as const
export type ControlAudience = (typeof CONTROL_AUDIENCES)[number]

/** Signed by the control plane for one call to `/api/managed/<aud>` (`export`: `/api/managed/export` and `/api/managed/export/<id>`). Valid for at most 5 minutes, once. */
export const controlTokenPayloadShape = z.object({
  workspaceId: z.string().min(1).max(128),
  aud: z.string().min(1).max(32),
  /** Unique per token: a token is accepted once. */
  jti: z.string().min(16).max(128),
  /** `aud: cron` only: the cron expression to run, one of SCHEDULES (shared/utils/scheduled-tasks.ts). */
  schedule: z.string().min(1).max(64).optional(),
  iat: z.number().int().positive(),
  exp: z.number().int().positive(),
})
export type ControlTokenPayload = z.output<typeof controlTokenPayloadShape>
export const CONTROL_TOKEN_MAX_TTL_SECONDS = 5 * 60

export type EntitlementsStatus = 'self-hosted' | 'active' | 'grace' | 'unverified'

export interface Entitlements {
  managed: boolean
  status: EntitlementsStatus
  /** Why the plan isn't fully in force (grace or unverified), for the admin banner; null otherwise. */
  problem: string | null
  workspaceId: string | null
  plan: { id: string; name: string }
  /** null = unlimited. */
  limits: Record<PlanLimitName, number | null>
  monitorMinIntervalSec: number | null
  features: Record<string, boolean>
  issuedAt: Date | null
  expiresAt: Date | null
}

const UNLIMITED: Record<PlanLimitName, null> = {
  seats: null,
  viewers: null,
  monitors: null,
  aiCredits: null,
  storageBytes: null,
  alertChannels: null,
  automations: null,
}

export const selfHostedEntitlements: Entitlements = Object.freeze({
  managed: false,
  status: 'self-hosted',
  problem: null,
  workspaceId: null,
  plan: { id: 'self-hosted', name: 'Self-hosted' },
  limits: UNLIMITED,
  monitorMinIntervalSec: null,
  features: {},
  issuedAt: null,
  expiresAt: null,
}) as Entitlements

/** Self-hosted: every feature is on. Managed: as the plan says (absent = off). */
export function entitlementFeature(ent: Entitlements, name: string) {
  return !ent.managed || ent.features[name] === true
}

// ---------------------------------------------------------------------------------------------------------------------
// Signatures: compact JWS with alg EdDSA (Ed25519), verified with WebCrypto
// ---------------------------------------------------------------------------------------------------------------------

export function base64UrlDecode(text: string): Uint8Array<ArrayBuffer> {
  const normal = text.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '')
  const padded = normal + '='.repeat((4 - (normal.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function base64UrlEncode(bytes: Uint8Array | ArrayBuffer): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  for (const b of view) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Public keys from NUXT_ENTITLEMENTS_PUBLIC_KEY: one or more (for rotation), each a PEM `PUBLIC KEY` block (SPKI) or
 * the raw 32-byte Ed25519 key in base64 or base64url, separated by commas or whitespace.
 */
export async function importControlPlaneKeys(text: string | undefined | null): Promise<CryptoKey[]> {
  const value = String(text ?? '').replace(/\\n/g, '\n')
  const keys: CryptoKey[] = []
  const pems = value.match(/-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----/g) ?? []
  for (const pem of pems) {
    const der = base64UrlDecode(pem.replace(/-----(BEGIN|END) PUBLIC KEY-----/g, ''))
    keys.push(await crypto.subtle.importKey('spki', der, { name: 'Ed25519' }, false, ['verify']))
  }
  const rest = pems.reduce((acc, pem) => acc.replace(pem, ' '), value)
  for (const part of rest.split(/[\s,]+/).filter(Boolean)) {
    const raw = base64UrlDecode(part)
    if (raw.length !== 32) throw new Error('An Ed25519 public key is 32 bytes (or a PEM PUBLIC KEY block)')
    keys.push(await crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']))
  }
  return keys
}

export type JwsResult = { ok: true; payload: unknown } | { ok: false; error: string }

/** Verifies a compact JWS (`header.payload.signature`) signed with EdDSA by any of `keys`, with the given `typ`. */
export async function verifyControlPlaneJws(token: string, keys: CryptoKey[], typ: string): Promise<JwsResult> {
  const parts = token.trim().split('.')
  if (parts.length !== 3) return { ok: false, error: 'not a compact JWS (header.payload.signature)' }
  const [h, p, s] = parts as [string, string, string]
  let header: { alg?: unknown; typ?: unknown; crit?: unknown }
  let payload: unknown
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlDecode(h)))
    payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(p)))
  } catch {
    return { ok: false, error: 'the header or payload is not base64url JSON' }
  }
  if (header.alg !== 'EdDSA' && header.alg !== 'Ed25519')
    return { ok: false, error: `unsupported alg ${String(header.alg)} (use EdDSA)` }
  if (header.typ !== typ) return { ok: false, error: `typ must be ${typ}` }
  if (header.crit !== undefined) return { ok: false, error: 'crit headers are not supported' }
  if (!keys.length) return { ok: false, error: 'no public key is configured (NUXT_ENTITLEMENTS_PUBLIC_KEY)' }
  let signature: Uint8Array<ArrayBuffer>
  try {
    signature = base64UrlDecode(s)
  } catch {
    return { ok: false, error: 'the signature is not base64url' }
  }
  const data = new TextEncoder().encode(`${h}.${p}`)
  for (const key of keys) {
    if (await crypto.subtle.verify({ name: 'Ed25519' }, key, signature, data)) return { ok: true, payload }
  }
  return { ok: false, error: 'the signature does not match' }
}

/** Why a signed document was refused, so each caller can word it (the plan banner, the owner and control calls). */
export type DocumentRefusal =
  'key' | 'signature' | 'payload' | 'workspace' | 'audience' | 'future' | 'expired' | 'lifetime'
export type DocumentResult<T> =
  { ok: true; payload: T } | { ok: false; reason: DocumentRefusal; error: string; detail?: string }

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function issuesOf(error: z.ZodError) {
  return error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
}

/**
 * The checks every document from the control plane goes through: the keys can be read, the signature matches with
 * the expected `typ`, the payload has the expected shape, it was issued for this workspace, and not in the future.
 * Expiry differs per kind (the plan has a grace period; short-lived tokens don't), so it is left to the caller.
 */
export async function verifyControlPlaneDocument<S extends z.ZodType<{ workspaceId: string; iat: number }>>(
  token: string,
  input: {
    typ: string
    shape: S
    publicKeys: string | null | undefined
    workspaceId: string | null | undefined
    now?: Date
  },
): Promise<DocumentResult<z.output<S>>> {
  let keys: CryptoKey[]
  try {
    keys = await importControlPlaneKeys(input.publicKeys)
  } catch (error) {
    const detail = messageOf(error)
    return { ok: false, reason: 'key', error: `the public key can't be read: ${detail}`, detail }
  }
  const verified = await verifyControlPlaneJws(token, keys, input.typ)
  if (!verified.ok) return { ok: false, reason: 'signature', error: verified.error, detail: verified.error }
  const parsed = input.shape.safeParse(verified.payload)
  if (!parsed.success) {
    const detail = issuesOf(parsed.error)
    return { ok: false, reason: 'payload', error: `malformed payload: ${detail}`, detail }
  }
  const payload = parsed.data
  const now = Math.floor((input.now ?? new Date()).getTime() / 1000)
  if (!input.workspaceId || payload.workspaceId !== input.workspaceId)
    return { ok: false, reason: 'workspace', error: 'issued for another workspace' }
  if (payload.iat > now + CLOCK_SKEW_SECONDS) return { ok: false, reason: 'future', error: 'issued in the future' }
  return { ok: true, payload }
}

/**
 * A short-lived token (owner bootstrap, control calls): the document checks, plus `aud` when `audience` is given, not
 * expired, and living at most `maxTtlSeconds`. Single use (`jti`) is checked by the caller, which has the database.
 */
export async function verifyShortLivedToken<
  S extends z.ZodType<{ workspaceId: string; iat: number; exp: number; aud?: string }>,
>(
  token: string,
  input: {
    typ: string
    shape: S
    maxTtlSeconds: number
    audience?: string
    publicKeys: string | null | undefined
    workspaceId: string | null | undefined
    now?: Date
  },
): Promise<DocumentResult<z.output<S>>> {
  const verified = await verifyControlPlaneDocument(token, input)
  if (!verified.ok) return verified
  const p = verified.payload
  const now = Math.floor((input.now ?? new Date()).getTime() / 1000)
  if (input.audience !== undefined && p.aud !== input.audience)
    return { ok: false, reason: 'audience', error: `issued for another use (aud must be ${input.audience})` }
  if (p.exp <= now) return { ok: false, reason: 'expired', error: 'expired' }
  if (p.exp - p.iat > input.maxTtlSeconds)
    return { ok: false, reason: 'lifetime', error: `lives longer than ${input.maxTtlSeconds} seconds` }
  return verified
}

// ---------------------------------------------------------------------------------------------------------------------
// Resolving the plan in force
// ---------------------------------------------------------------------------------------------------------------------

function unverified(workspaceId: string | null, problem: string): Entitlements {
  const { monitorMinIntervalSec, ...limits } = UNVERIFIED_LIMITS
  return {
    managed: true,
    status: 'unverified',
    problem,
    workspaceId,
    plan: { id: 'unverified', name: 'Unverified plan' },
    limits,
    monitorMinIntervalSec,
    features: {},
    issuedAt: null,
    expiresAt: null,
  }
}

/**
 * The plan in force. Self-hosted: no limits. Managed: the signed document's plan while it's valid, and for
 * ENTITLEMENTS_GRACE_SECONDS after it expires; otherwise (missing, invalid, another workspace's, or long expired)
 * UNVERIFIED_LIMITS, with `problem` saying why.
 */
export async function resolveEntitlements(input: {
  managed: boolean
  document: string | null | undefined
  publicKeys: string | null | undefined
  workspaceId: string | null | undefined
  now?: Date
}): Promise<Entitlements> {
  if (!input.managed) return selfHostedEntitlements
  const workspaceId = input.workspaceId?.trim() || null
  const now = Math.floor((input.now ?? new Date()).getTime() / 1000)
  if (!input.document?.trim())
    return unverified(workspaceId, 'No plan has been received from the control plane (NUXT_ENTITLEMENTS is empty).')
  const verified = await verifyControlPlaneDocument(input.document, {
    typ: ENTITLEMENTS_TYP,
    shape: entitlementsPayloadShape,
    publicKeys: input.publicKeys,
    workspaceId,
    now: input.now,
  })
  if (!verified.ok) {
    const problems: Record<DocumentRefusal, string> = {
      key: `The control plane's public key can't be read: ${verified.detail}`,
      signature: `The plan could not be verified: ${verified.detail}.`,
      payload: `The plan document is malformed: ${verified.detail}.`,
      workspace: 'The plan was issued for another workspace.',
      future: 'The plan was issued in the future; check the server clock.',
      // Not returned by verifyControlPlaneDocument; listed so every refusal has a message.
      audience: `The plan could not be verified: ${verified.error}.`,
      expired: `The plan could not be verified: ${verified.error}.`,
      lifetime: `The plan could not be verified: ${verified.error}.`,
    }
    return unverified(workspaceId, problems[verified.reason])
  }
  const doc = verified.payload
  if (now > doc.exp + ENTITLEMENTS_GRACE_SECONDS)
    return unverified(
      workspaceId,
      `The plan expired on ${new Date(doc.exp * 1000).toISOString().slice(0, 10)} and has not been renewed.`,
    )
  const l = doc.limits
  return {
    managed: true,
    status: now > doc.exp ? 'grace' : 'active',
    problem:
      now > doc.exp
        ? `The plan expired on ${new Date(doc.exp * 1000).toISOString().slice(0, 10)}; it keeps applying for a few days while it's renewed.`
        : null,
    workspaceId,
    plan: doc.plan,
    limits: {
      seats: l.seats ?? null,
      viewers: l.viewers ?? null,
      monitors: l.monitors ?? null,
      aiCredits: l.aiCreditsPerMonth ?? null,
      storageBytes: l.storageBytes ?? null,
      alertChannels: l.alertChannels ?? null,
      automations: l.automations ?? null,
    },
    monitorMinIntervalSec: l.monitorMinIntervalSec ?? null,
    features: doc.features,
    issuedAt: new Date(doc.iat * 1000),
    expiresAt: new Date(doc.exp * 1000),
  }
}

/** Checks and parses an owner-bootstrap token (signature, typ, workspace, lifetime). Replay is checked by the caller. */
export async function verifyOwnerBootstrapToken(
  token: string,
  input: { publicKeys: string | null | undefined; workspaceId: string | null | undefined; now?: Date },
): Promise<DocumentResult<OwnerBootstrapPayload>> {
  return verifyShortLivedToken(token, {
    ...input,
    typ: OWNER_BOOTSTRAP_TYP,
    shape: ownerBootstrapPayloadShape,
    maxTtlSeconds: OWNER_BOOTSTRAP_MAX_TTL_SECONDS,
  })
}

/**
 * Checks and parses a control token for `/api/managed/<audience>` (signature, `typ: ticketer-control+jws`, workspace,
 * `aud`, at most 5 minutes; for `cron`, a known `schedule`). Replay is checked by the caller.
 */
export async function verifyControlToken(
  token: string,
  input: {
    audience: ControlAudience
    publicKeys: string | null | undefined
    workspaceId: string | null | undefined
    now?: Date
  },
): Promise<DocumentResult<ControlTokenPayload>> {
  const verified = await verifyShortLivedToken(token, {
    ...input,
    typ: CONTROL_TYP,
    shape: controlTokenPayloadShape,
    maxTtlSeconds: CONTROL_TOKEN_MAX_TTL_SECONDS,
  })
  if (verified.ok && input.audience === 'cron' && !isSchedule(verified.payload.schedule)) {
    return {
      ok: false,
      reason: 'payload',
      error: `malformed payload: schedule must be one of ${SCHEDULES.map((s) => `"${s}"`).join(', ')}`,
    }
  }
  return verified
}

// ---------------------------------------------------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------------------------------------------------

export interface PlanLimitExceeded {
  code: 'plan_limit'
  limit: PlanLimitName | 'monitorMinIntervalSec'
  plan: string
  max: number
  current: number
}

/** null when `current + adding` fits within the limit (or there is none); otherwise what was exceeded. */
export function planLimitExceeded(
  ent: Entitlements,
  name: PlanLimitName,
  current: number,
  adding = 1,
): PlanLimitExceeded | null {
  const max = ent.limits[name]
  if (max === null || max === undefined || adding <= 0) return null
  if (current + adding <= max) return null
  return { code: 'plan_limit', limit: name, plan: ent.plan.name, max, current }
}

const LIMIT_WORDS: Record<PlanLimitExceeded['limit'], (max: number) => string> = {
  seats: (n) => `${n} ${n === 1 ? 'seat' : 'seats'} (admins and members)`,
  viewers: (n) => `${n} ${n === 1 ? 'viewer' : 'viewers'}`,
  monitors: (n) => `${n} ${n === 1 ? 'monitor' : 'monitors'}`,
  aiCredits: (n) => `${n} AI credits a month`,
  storageBytes: (n) => `${formatPlanBytes(n)} of file storage`,
  alertChannels: (n) => `${n} alert ${n === 1 ? 'channel' : 'channels'}`,
  automations: (n) => `${n} ${n === 1 ? 'automation' : 'automations'}`,
  monitorMinIntervalSec: (n) =>
    `checks every ${n >= 60 ? `${Math.round(n / 60)} minute${n === 60 ? '' : 's'}` : `${n} seconds`} at most`,
}

export function planLimitMessage(problem: PlanLimitExceeded) {
  return `The ${problem.plan} plan includes ${LIMIT_WORDS[problem.limit](problem.max)}. An admin can change the plan in Settings → Plan.`
}

export function formatPlanBytes(bytes: number) {
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${unit === 0 ? value : Number(value.toFixed(value < 10 ? 1 : 0))} ${units[unit]}`
}

// ---------------------------------------------------------------------------------------------------------------------
// Blob storage prefix
// ---------------------------------------------------------------------------------------------------------------------

/** A workspace id usable as a storage prefix: letters, digits, - and _ only. */
export function isValidWorkspaceId(id: string) {
  return /^[A-Za-z0-9_-]{1,64}$/.test(id)
}

/**
 * Where a new blob is written: `<workspaceId>/<pathname>` in managed mode, `pathname` as-is otherwise. The stored
 * pathname (with the prefix) is what gets saved, so reads and deletes use it unchanged.
 */
export function managedBlobKey(workspaceId: string | null, pathname: string) {
  if (!workspaceId) return pathname
  if (!isValidWorkspaceId(workspaceId)) throw new Error('NUXT_WORKSPACE_ID must be 1-64 letters, digits, - or _')
  const clean = pathname.replace(/^\/+/, '')
  return clean.startsWith(`${workspaceId}/`) ? clean : `${workspaceId}/${clean}`
}
