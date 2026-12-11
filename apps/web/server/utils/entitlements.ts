import type { H3Event } from 'h3'
import { count, eq, sql, sum } from 'drizzle-orm'
import { db, schema } from 'hub:db'
import {
  countActivePeople,
  countAiTokensThisMonth,
  countOpenInvites,
  countUsage,
  type CountedRole,
} from './managed/usage-counts'
import type { Entitlements, PlanLimitExceeded, PlanLimitName } from '#shared/utils/entitlements'

/**
 * Managed mode (apps/docs/guide/managed-mode.md): a workspace run by a hosting service, whose plan comes from a document
 * signed by the service's control plane (NUXT_ENTITLEMENTS). Self-hosted instances (NUXT_MANAGED unset) have no limits
 * and every feature on: everything here returns early for them.
 *
 * Limits only stop adding things. Reading, changing and deleting what exists always works, even over a limit.
 */
const log = useLogger('plan')

function flag(value: unknown) {
  return ['1', 'true', 'yes', 'on'].includes(
    String(value ?? '')
      .trim()
      .toLowerCase(),
  )
}
function text(value: unknown) {
  return value === undefined || value === null ? '' : String(value).trim()
}

export interface ManagedConfig {
  managed: boolean
  workspaceId: string | null
  /** The hosting service's name for "Managed by …" (NUXT_MANAGED_NAME). */
  name: string
  /** The service's console, where the plan, export and deletion are handled (NUXT_MANAGED_CONSOLE_URL). */
  consoleUrl: string | null
  /** "Sign in with <service>" (NUXT_MANAGED_OIDC_*); null when not configured. */
  oidc: { issuer: string; clientId: string; clientSecret: string; name: string } | null
}

export function managedConfig(event?: H3Event): ManagedConfig {
  const c = useRuntimeConfig(event) as Record<string, unknown>
  const managed = flag(c.managed)
  if (!managed) return { managed: false, workspaceId: null, name: '', consoleUrl: null, oidc: null }
  const name = text(c.managedName) || 'your hosting provider'
  const issuer = text(c.managedOidcIssuer)
  const clientId = text(c.managedOidcClientId)
  return {
    managed,
    workspaceId: text(c.workspaceId) || null,
    name,
    consoleUrl: text(c.managedConsoleUrl) || null,
    oidc:
      issuer && clientId
        ? { issuer, clientId, clientSecret: text(c.managedOidcClientSecret), name: text(c.managedOidcName) || name }
        : null,
  }
}

export function isManaged(event?: H3Event) {
  return managedConfig(event).managed
}

// Verified once per process or isolate per document; re-resolved every minute so expiry is noticed.
let cached: { key: string; at: number; value: Promise<Entitlements> } | undefined
const CACHE_MS = 60_000

/** The plan in force: no limits when self-hosted. */
export async function entitlements(event?: H3Event): Promise<Entitlements> {
  const m = managedConfig(event)
  if (!m.managed) return selfHostedEntitlements
  const c = useRuntimeConfig(event) as Record<string, unknown>
  const document = text(c.entitlements)
  const publicKeys = text(c.entitlementsPublicKey)
  const key = `${m.workspaceId}|${publicKeys}|${document}`
  if (!cached || cached.key !== key || Date.now() - cached.at > CACHE_MS) {
    const value = resolveEntitlements({ managed: true, document, publicKeys, workspaceId: m.workspaceId }).then(
      (ent) => {
        if (ent.problem) log.warn(ent.problem, { status: ent.status, plan: ent.plan.id })
        return ent
      },
    )
    cached = { key, at: Date.now(), value }
  }
  return cached.value
}

/** A limit of the plan in force; null = unlimited. */
export async function planLimit(event: H3Event | undefined, name: PlanLimitName) {
  return (await entitlements(event)).limits[name]
}

export async function planFeature(event: H3Event | undefined, name: string) {
  return entitlementFeature(await entitlements(event), name)
}

export function planLimitError(problem: PlanLimitExceeded) {
  return createError({
    status: 402,
    statusMessage: 'Plan limit reached',
    message: planLimitMessage(problem),
    data: problem,
  })
}

/** Throws 402 `plan_limit` when adding `adding` to `current` would go past the plan's limit `name`. */
export async function assertWithinLimit(event: H3Event | undefined, name: PlanLimitName, current: number, adding = 1) {
  const ent = await entitlements(event)
  const problem = planLimitExceeded(ent, name, current, adding)
  if (problem) {
    log.info('refused by the plan', { limit: name, max: problem.max, current, adding, plan: ent.plan.id })
    throw planLimitError(problem)
  }
}

/** For settings the hosting service controls: 403 with `data.code = managed_setting`. */
export function managedSettingError(event: H3Event | undefined, what: string) {
  const m = managedConfig(event)
  return createError({
    status: 403,
    message: `${what} is managed by ${m.name}.`,
    data: { code: 'managed_setting', managedBy: m.name },
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// People: seats (admins and members) and viewers
// ---------------------------------------------------------------------------------------------------------------------

/** The limit a role counts against, or null for people outside the team. */
export function limitForRole(role: UserRole): 'seats' | 'viewers' | null {
  return role === 'admin' || role === 'member' ? 'seats' : role === 'viewer' ? 'viewers' : null
}

function rolesOf(name: 'seats' | 'viewers'): CountedRole[] {
  return name === 'seats' ? ['admin', 'member'] : ['viewer']
}

/** Active accounts with these roles: not guests, apps' bots or suspended people. */
function countPeople(roles: CountedRole[], excludeUserId?: string) {
  return countActivePeople(db, roles, excludeUserId)
}

function countPendingInvites(roles: CountedRole[], excludeInviteId?: number) {
  return countOpenInvites(db, roles, { excludeInviteId })
}

/**
 * Refuses giving someone `role` (a new account, a role change, a reactivation or an invitation) when its limit is used
 * up. `pendingInvites` also counts unanswered invitations (when inviting); `userId` is the person whose role changes,
 * not counted twice.
 */
export async function assertRoleWithinPlan(
  event: H3Event | undefined,
  role: UserRole,
  opts: { userId?: string; pendingInvites?: boolean; excludeInviteId?: number } = {},
) {
  const name = limitForRole(role)
  if (!name) return
  const ent = await entitlements(event)
  if (ent.limits[name] === null) return
  const roles = rolesOf(name)
  const current =
    (await countPeople(roles, opts.userId)) +
    (opts.pendingInvites ? await countPendingInvites(roles, opts.excludeInviteId) : 0)
  await assertWithinLimit(event, name, current, 1)
}

/** Like `assertRoleWithinPlan`, but answers instead of throwing (for sign-in flows that pick another outcome). */
export async function roleFitsPlan(event: H3Event | undefined, role: UserRole, opts: { userId?: string } = {}) {
  try {
    await assertRoleWithinPlan(event, role, opts)
    return true
  } catch (error) {
    if ((error as { data?: { code?: string } }).data?.code === 'plan_limit') return false
    throw error
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Monitors, alert channels, automations
// ---------------------------------------------------------------------------------------------------------------------

export async function assertCanAddMonitor(event: H3Event) {
  if ((await planLimit(event, 'monitors')) === null) return
  const [row] = await db.select({ n: count() }).from(schema.monitors)
  await assertWithinLimit(event, 'monitors', row?.n ?? 0)
}

/** Refuses an interval shorter than the plan allows. */
export async function assertMonitorInterval(event: H3Event, intervalSec: number) {
  const ent = await entitlements(event)
  const min = ent.monitorMinIntervalSec
  if (min !== null && intervalSec < min) {
    throw planLimitError({
      code: 'plan_limit',
      limit: 'monitorMinIntervalSec',
      plan: ent.plan.name,
      max: min,
      current: intervalSec,
    })
  }
}

/** The interval a monitor actually runs at: its own, or the plan's minimum when that's longer. */
export async function effectiveMonitorInterval(event: H3Event | undefined, intervalSec: number) {
  const min = (await entitlements(event)).monitorMinIntervalSec
  return min !== null ? Math.max(min, intervalSec) : intervalSec
}

export async function assertCanAddAlertChannel(event: H3Event) {
  if ((await planLimit(event, 'alertChannels')) === null) return
  const [row] = await db.select({ n: count() }).from(schema.alertChannels)
  await assertWithinLimit(event, 'alertChannels', row?.n ?? 0)
}

export async function assertCanAddAutomation(event: H3Event) {
  if ((await planLimit(event, 'automations')) === null) return
  const [row] = await db.select({ n: count() }).from(schema.automations)
  await assertWithinLimit(event, 'automations', row?.n ?? 0)
}

// ---------------------------------------------------------------------------------------------------------------------
// AI credits
// ---------------------------------------------------------------------------------------------------------------------

/** Tokens used this calendar month (UTC). */
export function aiTokensThisMonth() {
  return countAiTokensThisMonth(db)
}

/**
 * Stops AI once this month's credits are used. Calls made with the workspace's own provider key (when the plan has
 * `byoAiKey`) aren't counted against the plan.
 */
export async function assertAiCredits(
  event: H3Event | undefined,
  config: { provider: string; sources: Record<string, SettingSource> },
) {
  const ent = await entitlements(event)
  const max = ent.limits.aiCredits
  if (max === null) return
  if (entitlementFeature(ent, 'byoAiKey') && config.provider !== 'workers-ai' && config.sources.apiKey === 'settings')
    return
  const used = Math.floor((await aiTokensThisMonth()) / AI_TOKENS_PER_CREDIT)
  // Each call costs at most a few credits, so a call is allowed while any credit is left.
  if (used >= max)
    throw planLimitError({ code: 'plan_limit', limit: 'aiCredits', plan: ent.plan.name, max, current: used })
}

// ---------------------------------------------------------------------------------------------------------------------
// Storage: a running total of attachment bytes, kept in the `settings` table (managed mode only)
// ---------------------------------------------------------------------------------------------------------------------

const STORAGE_KEY = 'managed.storage'
/** The running total is recounted from the attachments table at most this often (and whenever it's missing). */
const RECOUNT_MS = 24 * 60 * 60 * 1000

/** Recounts stored attachment bytes from the database and saves the total. */
export async function recountStorage() {
  const [row] = await db.select({ bytes: sum(schema.attachments.size) }).from(schema.attachments)
  const bytes = Number(row?.bytes ?? 0)
  await setSetting(STORAGE_KEY, { bytes, countedAt: Date.now() })
  return bytes
}

/** Attachment bytes stored, from the running total (recounted daily). */
export async function storageUsed() {
  const row = await db.query.settings.findFirst({ where: eq(schema.settings.key, STORAGE_KEY) })
  const value = row?.value as { bytes?: unknown; countedAt?: unknown } | undefined
  if (
    typeof value?.bytes !== 'number' ||
    typeof value.countedAt !== 'number' ||
    Date.now() - value.countedAt > RECOUNT_MS
  )
    return recountStorage()
  return value.bytes
}

/** Adds (or, negative, removes) bytes from the running total. Managed mode only; a missing total is recounted later. */
export async function addStorageUsage(delta: number) {
  if (!delta || !isManaged()) return
  try {
    await db.run(
      sql`update ${schema.settings} set value = json_set(value, '$.bytes', max(0, coalesce(json_extract(value, '$.bytes'), 0) + ${Math.round(delta)})) where key = ${STORAGE_KEY}`,
    )
  } catch (error) {
    log.warn('storage total not updated; it is recounted daily', {
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

/** Refuses an upload of `bytes` that would go past the plan's storage. */
export async function assertStorageFor(event: H3Event | undefined, bytes: number) {
  if (!bytes || (await planLimit(event, 'storageBytes')) === null) return
  await assertWithinLimit(event, 'storageBytes', await storageUsed(), bytes)
}

// ---------------------------------------------------------------------------------------------------------------------
// Settings → Plan
// ---------------------------------------------------------------------------------------------------------------------

export async function planView(event: H3Event): Promise<PlanView> {
  const m = managedConfig(event)
  if (!m.managed) return { managed: false }
  const ent = await entitlements(event)
  const [seats, viewers, pendingSeats, pendingViewers, [monitors], [channels], [autos], storage, tokens] =
    await Promise.all([
      countPeople(['admin', 'member']),
      countPeople(['viewer']),
      countPendingInvites(['admin', 'member']),
      countPendingInvites(['viewer']),
      db.select({ n: count() }).from(schema.monitors),
      db.select({ n: count() }).from(schema.alertChannels),
      db.select({ n: count() }).from(schema.automations),
      storageUsed(),
      aiTokensThisMonth(),
    ])
  const usage = (name: PlanLimitName, used: number, pending = 0): PlanUsage => {
    const max = ent.limits[name]
    return { name, used, pending, max, ratio: max === null ? null : max === 0 ? 1 : used / max }
  }
  return {
    managed: true,
    managedBy: m.name,
    consoleUrl: m.consoleUrl,
    workspaceId: m.workspaceId,
    status: ent.status,
    problem: ent.problem,
    plan: ent.plan,
    monitorMinIntervalSec: ent.monitorMinIntervalSec,
    features: ent.features,
    expiresAt: ent.expiresAt?.toISOString() ?? null,
    usage: [
      usage('seats', seats, pendingSeats),
      usage('viewers', viewers, pendingViewers),
      usage('monitors', monitors?.n ?? 0),
      usage('storageBytes', storage),
      usage('aiCredits', Math.floor(tokens / AI_TOKENS_PER_CREDIT)),
      usage('alertChannels', channels?.n ?? 0),
      usage('automations', autos?.n ?? 0),
    ],
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Usage for the control plane (`GET /api/managed/usage`)
// ---------------------------------------------------------------------------------------------------------------------

/** What the workspace uses, as the plan counts it: counts only, no names, emails or content. */
export async function workspaceUsage(event: H3Event) {
  const m = managedConfig(event)
  const [ent, counts, storageBytes] = await Promise.all([entitlements(event), countUsage(db), storageUsed()])
  return {
    workspaceId: m.workspaceId,
    measuredAt: new Date().toISOString(),
    plan: { id: ent.plan.id, status: ent.status },
    seats: counts.seats,
    viewers: counts.viewers,
    monitors: counts.monitors,
    alertChannels: counts.alertChannels,
    automations: counts.automations,
    storageBytes,
    aiCreditsThisMonth: Math.floor(counts.aiTokensThisMonth / AI_TOKENS_PER_CREDIT),
    pendingInvitations: counts.pendingInvitations,
  }
}
