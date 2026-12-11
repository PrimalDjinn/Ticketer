import type { H3Event } from 'h3'
import { db } from 'hub:db'
import { claimTokenId, pruneTokenIds } from './token-ids'

/**
 * Managed mode: calls from the hosting service's control plane to `/api/managed/*`, each authenticated by a signed token
 * that works once. Contract: apps/docs/guide/managed-mode.md.
 */
const log = useLogger('managed')

/** Prefix of the used-token rows for control tokens (owner tokens keep their own, utils/managed/owner.ts). */
const CONTROL_JTI_PREFIX = 'managed.control.jti.'
/** A control token is accepted for 10 minutes at most (5 minutes of life plus 5 of clock skew); keep ids an hour. */
const CONTROL_JTI_KEEP_MS = 60 * 60 * 1000

/** The bearer token of the request, or null. */
function bearerToken(event: H3Event) {
  const header = getRequestHeader(event, 'authorization') ?? ''
  const match = /^Bearer\s+(\S{20,8192})\s*$/i.exec(header)
  return match ? match[1]! : null
}

/**
 * Authenticates a control-plane call for `audience`: 404 unless managed, 401 `missing_token` or `invalid_token`,
 * 409 `token_used` for a replayed `jti`, 429 after repeated bad tokens from one address. Returns the verified payload.
 */
export async function verifyControlRequest(event: H3Event, audience: ControlAudience): Promise<ControlTokenPayload> {
  const m = managedConfig(event)
  if (!m.managed) throw createError({ status: 404, message: 'Not found' })
  setResponseHeader(event, 'cache-control', 'no-store')
  // Tokens are signed, but an address that keeps sending bad ones is slowed down.
  const failures = [authLimit('badCredential', clientAddressKey(event))]
  await refuseWhileLimited(event, failures)
  const token = bearerToken(event)
  if (!token) {
    await countFailure(event, failures)
    throw createError({
      status: 401,
      message: 'Send a control token as Authorization: Bearer <token>',
      data: { code: 'missing_token' },
    })
  }
  const c = useRuntimeConfig(event) as Record<string, unknown>
  const verified = await verifyControlToken(token, {
    audience,
    publicKeys: String(c.entitlementsPublicKey ?? ''),
    workspaceId: m.workspaceId,
  })
  if (!verified.ok) {
    log.warn('control token refused', { audience, reason: verified.reason, error: verified.error })
    await countFailure(event, failures)
    throw createError({
      status: 401,
      message: `The control token was refused: ${verified.error}`,
      data: { code: 'invalid_token', reason: verified.reason },
    })
  }
  if (!(await claimTokenId(db, CONTROL_JTI_PREFIX, verified.payload.jti)))
    throw createError({ status: 409, message: 'This control token was already used', data: { code: 'token_used' } })
  await pruneTokenIds(db, CONTROL_JTI_PREFIX, CONTROL_JTI_KEEP_MS).catch(() => {})
  return verified.payload
}

/** The context Nitro's Cloudflare `scheduled` handler gives tasks, rebuilt from a request (empty on Node). */
export function scheduledTaskContext(event: H3Event) {
  const cf = event.context.cloudflare as { env?: unknown; context?: unknown } | undefined
  return cf?.env && cf.context ? { cloudflare: { env: cf.env, context: cf.context } } : {}
}
