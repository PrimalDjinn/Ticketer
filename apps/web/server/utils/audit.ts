import type { H3Event } from 'h3'
import { and, count, desc, eq, gte, isNotNull, lt, lte, max, or, sql } from 'drizzle-orm'
import { ulid } from 'ulid'
import { z } from 'zod'
import { db, schema } from 'hub:db'
// Explicit, not auto-imported: `auditQuery` uses these while this module loads.
import { AUDIT_ACTION_NAMES, AUDIT_ACTIONS, AUDIT_AREAS, auditActionsIn, redactAuditData, type AuditAction, type AuditActorType, type AuditArea, type AuditData } from '#shared/utils/audit'

/**
 * The audit log (Settings → Audit log, docs/admin/audit-log.md): who did what to people, security, settings, apps and
 * monitoring. Handlers call `audit()` after a change succeeds. What may be stored is decided by the action's allowlist
 * in shared/utils/audit.ts, never by the caller: secrets end up as a changed field name at most.
 */
const log = useLogger('audit')

/** Entries are kept this long, then removed by the hourly housekeeping job. */
export const AUDIT_RETENTION_DAYS = 365
/** Network address and browser are personal data: kept long enough to investigate an incident, then dropped. */
export const AUDIT_NETWORK_DAYS = 90
export const AUDIT_PAGE_SIZE = 50
/** CSV exports stop after this many entries; narrow the filters for more. */
export const AUDIT_EXPORT_LIMIT = 10_000
/** Failed sign-ins recorded per network address per hour; beyond this they are only counted in the server log. */
const FAILED_SIGN_IN_CAP = 100

export interface AuditTarget {
  type: string
  id?: string | number | null
  name?: string | null
}

export interface AuditActor {
  type: AuditActorType
  id: string | null
  name: string | null
}

type AuditRow = typeof schema.auditLog.$inferSelect

/** Who is acting: the person, app or automation the request was authenticated as (see setEventActor). */
function actorFrom(event: H3Event | null): AuditActor {
  const actor = event?.context.eventActor as EventActor | undefined
  if (!actor) return { type: 'system', id: null, name: null }
  const type: AuditActorType = actor.type === 'user' ? 'person' : actor.type === 'app' ? 'app' : actor.type === 'system' ? 'system' : 'automation'
  return { type, id: actor.id, name: actor.name }
}

function cut(value: string | null | undefined, max: number) {
  return value ? value.slice(0, max) : null
}

/**
 * Records an entry. Never throws: a failure is logged and the request carries on. `data` is reduced to the action's
 * allowlist before it is stored.
 */
export async function audit(event: H3Event | null, action: AuditAction, target: AuditTarget | null, data?: AuditData, options: { actor?: AuditActor } = {}) {
  try {
    const actor = options.actor ?? actorFrom(event)
    await db.insert(schema.auditLog).values({
      id: ulid(),
      at: new Date(),
      actorType: actor.type,
      actorId: cut(actor.id, 64),
      actorName: cut(actor.name, 200),
      action,
      targetType: cut(target?.type, 40),
      targetId: target?.id === undefined || target.id === null ? null : cut(String(target.id), 64),
      targetName: cut(target?.name, 320),
      data: redactAuditData(action, data),
      ip: event ? cut(clientIp(event), 64) : null,
      userAgent: event ? cut(getRequestHeader(event, 'user-agent'), 400) : null,
    })
  } catch (error) {
    log.error('could not record an audit entry', { action, error: error instanceof Error ? error.message : String(error) })
  }
}

/** A person, for `options.actor` when nobody is signed in yet (sign-in, sign-up). */
export function personActor(user: { id: string; name: string | null; isGuest?: boolean }): AuditActor {
  return { type: 'person', id: user.id, name: displayName(user) }
}

/**
 * A failed sign-in (or, with `action: 'auth.two_factor_failed'`, a failed second step). The attempted password or code is never recorded, and the email only when it belongs to an account (a
 * mistyped address can be a password typed in the wrong box). Records how many failures came from the same address in
 * the last hour; past `FAILED_SIGN_IN_CAP` they're no longer stored one by one, so a script can't flood the log.
 */
export async function auditFailedSignIn(
  event: H3Event,
  details: { method: string; reason: string; user?: { id: string; name: string | null; email: string | null } | null; app?: { id: string; name: string }; action?: 'auth.sign_in_failed' | 'auth.two_factor_failed' },
) {
  const action = details.action ?? 'auth.sign_in_failed'
  try {
    const ip = clientIp(event)
    const since = new Date(Date.now() - 3_600_000)
    const [recent] = await db
      .select({ value: count() })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, action), gte(schema.auditLog.at, since), ip ? eq(schema.auditLog.ip, ip) : sql`${schema.auditLog.ip} IS NULL`))
    const failures = (recent?.value ?? 0) + 1
    if (failures > FAILED_SIGN_IN_CAP) {
      log.warn('failed sign-in not recorded: too many from this address', { failures })
      return
    }
    const user = details.user
    await audit(
      event,
      action,
      user ? { type: 'user', id: user.id, name: user.email ?? user.name } : null,
      { method: details.method, reason: details.reason, app: details.app, failuresLastHour: failures },
      { actor: { type: 'person', id: null, name: null } },
    )
  } catch (error) {
    log.error('could not record a failed sign-in', { error: error instanceof Error ? error.message : String(error) })
  }
}

/**
 * Account deletion: the person's name and email leave the audit log (entries stay, under their account ID), in step
 * with the rest of their personal data. Their invitations go too.
 */
export async function forgetPersonInAuditLog(user: { id: string; email: string | null }) {
  const a = schema.auditLog
  await db.update(a).set({ actorName: displayName(null) }).where(eq(a.actorId, user.id))
  await db.update(a).set({ targetName: null }).where(and(eq(a.targetType, 'user'), eq(a.targetId, user.id)))
  if (user.email) await db.update(a).set({ targetName: null }).where(and(eq(a.targetType, 'invite'), eq(a.targetName, user.email)))
}

/** Hourly housekeeping: entries older than `AUDIT_RETENTION_DAYS` go; past `AUDIT_NETWORK_DAYS` they lose address and browser. */
export async function pruneAuditLog() {
  const a = schema.auditLog
  const day = 86_400_000
  await db.delete(a).where(lt(a.at, new Date(Date.now() - AUDIT_RETENTION_DAYS * day)))
  await db
    .update(a)
    .set({ ip: null, userAgent: null })
    .where(and(lt(a.at, new Date(Date.now() - AUDIT_NETWORK_DAYS * day)), or(isNotNull(a.ip), isNotNull(a.userAgent))))
}

export const auditQuery = z.object({
  /** Who did it: an account ID. */
  actor: z.string().trim().min(1).max(64).optional(),
  area: z.enum(AUDIT_AREAS).optional(),
  action: z.enum(AUDIT_ACTION_NAMES as [AuditAction, ...AuditAction[]]).optional(),
  /** Inclusive range, as ISO date-times (the page sends the start and end of the chosen local days). */
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
})
export type AuditQuery = z.output<typeof auditQuery>

export function auditWhere(query: AuditQuery) {
  const a = schema.auditLog
  // An area lists at most a few dozen actions: well under D1's 100 bound parameters.
  const actions = query.action ? [query.action] : query.area ? auditActionsIn(query.area) : null
  return and(
    query.actor ? eq(a.actorId, query.actor) : undefined,
    actions ? inList(a.action, actions) : undefined,
    query.from ? gte(a.at, new Date(query.from)) : undefined,
    query.to ? lte(a.at, new Date(query.to)) : undefined,
  )
}

export function toAuditDTO(row: AuditRow) {
  const meta = (AUDIT_ACTIONS as Record<string, { area: AuditArea; label: string }>)[row.action]
  return {
    id: row.id,
    at: row.at,
    actor: { type: row.actorType, id: row.actorId, name: row.actorName },
    action: row.action,
    label: meta?.label ?? row.action,
    area: meta?.area ?? null,
    target: row.targetType ? { type: row.targetType, id: row.targetId, name: row.targetName } : null,
    data: row.data,
    ip: row.ip,
    userAgent: row.userAgent,
  }
}
export type AuditEntryDTO = ReturnType<typeof toAuditDTO>

/** One page of entries, newest first, with the total and the people who appear in the log (for the filter). */
export async function listAudit(query: AuditQuery) {
  const a = schema.auditLog
  const where = auditWhere(query)
  const [rows, [total], actors] = await Promise.all([
    db.select().from(a).where(where).orderBy(desc(a.id)).limit(AUDIT_PAGE_SIZE).offset((query.page - 1) * AUDIT_PAGE_SIZE),
    db.select({ value: count() }).from(a).where(where),
    db
      .select({ id: a.actorId, name: max(a.actorName), type: max(a.actorType) })
      .from(a)
      .where(isNotNull(a.actorId))
      .groupBy(a.actorId)
      .orderBy(max(a.actorName))
      .limit(500),
  ])
  return {
    items: rows.map(toAuditDTO),
    total: total?.value ?? 0,
    page: query.page,
    pageSize: AUDIT_PAGE_SIZE,
    actors: actors.filter((r): r is typeof r & { id: string } => !!r.id),
  }
}

/** A CSV cell: quoted, and never read as a formula by a spreadsheet. */
function csvCell(value: unknown) {
  let text = value === null || value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

/** Every entry matching the filters (up to `AUDIT_EXPORT_LIMIT`), newest first, as CSV. */
export async function auditCsv(query: AuditQuery) {
  const a = schema.auditLog
  const where = auditWhere(query)
  const lines = [['Time (UTC)', 'Actor type', 'Actor ID', 'Actor', 'Action', 'Description', 'Target type', 'Target ID', 'Target', 'Details', 'IP address', 'User agent'].map(csvCell).join(',')]
  let before: string | null = null
  for (let fetched = 0; fetched < AUDIT_EXPORT_LIMIT; ) {
    const batch = Math.min(500, AUDIT_EXPORT_LIMIT - fetched)
    const rows: AuditRow[] = await db
      .select()
      .from(a)
      .where(and(where, before ? lt(a.id, before) : undefined))
      .orderBy(desc(a.id))
      .limit(batch)
    for (const row of rows) {
      const dto = toAuditDTO(row)
      lines.push(
        [row.at.toISOString(), row.actorType, row.actorId, row.actorName, row.action, dto.label, row.targetType, row.targetId, row.targetName, Object.keys(row.data).length ? row.data : '', row.ip, row.userAgent]
          .map(csvCell)
          .join(','),
      )
    }
    fetched += rows.length
    if (rows.length < batch) break
    before = rows.at(-1)!.id
  }
  return `${lines.join('\r\n')}\r\n`
}
