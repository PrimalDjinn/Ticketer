import type { H3Event } from 'h3'
import { and, asc, desc, eq, gte, isNotNull, isNull, lt, lte, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * Uptime monitoring (rfcs/0003-uptime-monitoring.md). The every-minute job checks the monitors that are due; a monitor
 * goes down after `confirmAfter` failed checks in a row, which opens an outage, records `monitor.down` in the event log,
 * alerts its channels and notifies admins and members in the app; the first good check closes it (`monitor.up`).
 * Channels that fail a down or up alert get it again on the next runs, up to `ALERT_ATTEMPTS` tries in all.
 *
 * History: raw checks for `RAW_DAYS`, hourly rollups for 90 days, daily rollups and outages for good. Rollups are
 * recomputed from raw rows (idempotent), so a missed run catches up.
 */
const log = useLogger('monitoring')
export const RAW_DAYS = 7
const HOURLY_DAYS = 90
const HOUR = 3_600_000
const DAY = 86_400_000
/** Checks one run may start: well under Workers' subrequest limit, and gentle on a small server. */
const MAX_PER_RUN = 50
const PARALLEL = 10
/** Tries at a down or up alert per channel, the first included. Retries wait 1, 2, 4, then 8 minutes. */
const ALERT_ATTEMPTS = 5
/** When to try again after `attempts` tries; a little early, since the job runs once a minute. */
const retryAt = (from: number, attempts: number) => from + 60_000 * 2 ** (attempts - 1) - 5000

type MonitorRow = typeof schema.monitors.$inferSelect

// --- input ---------------------------------------------------------------------------------------------------------

const headerName = z.string().regex(/^[A-Za-z0-9-]{1,100}$/)
export const monitorBody = z
  .object({
    name: z.string().trim().min(1).max(80),
    publicName: z.string().trim().max(80).nullable().default(null),
    group: z.string().trim().max(60).nullable().default(null),
    type: z.enum(['http', 'keyword']).default('http'),
    url: z.string().trim().url().max(2000).refine((u) => /^https?:\/\//i.test(u), 'Use an http:// or https:// address'),
    method: z.enum(['GET', 'HEAD', 'POST']).default('GET'),
    /** Replaces the stored headers; absent keeps them; {} clears them. */
    headers: z.record(headerName, z.string().max(2000)).optional(),
    statusMin: z.number().int().min(100).max(599).default(200),
    statusMax: z.number().int().min(100).max(599).default(399),
    keyword: z.string().max(500).nullable().default(null),
    keywordAbsent: z.boolean().default(false),
    timeoutMs: z.number().int().min(1000).max(30_000).default(10_000),
    intervalSec: z.union([z.literal(60), z.literal(120), z.literal(300), z.literal(600), z.literal(1800), z.literal(3600)]).default(60),
    confirmAfter: z.number().int().min(1).max(10).default(2),
    degradedMs: z.number().int().min(100).max(30_000).nullable().default(null),
    public: z.boolean().default(false),
    enabled: z.boolean().default(true),
    channelIds: z.array(z.number().int().positive()).max(20).default([]),
    remindMinutes: z.number().int().min(5).max(1440).nullable().default(null),
  })
  .refine((m) => m.statusMin <= m.statusMax, { message: 'The lowest status must not be above the highest', path: ['statusMin'] })
  .refine((m) => m.type !== 'keyword' || !!m.keyword?.trim(), { message: 'Give the keyword to look for', path: ['keyword'] })

export const monitorParams = z.object({ id: z.coerce.number().int().positive() })

export async function checkMonitorUrl(url: string) {
  const problem = await webhookUrlProblem(url)
  if (problem) throw createError({ status: 400, message: problem })
}

// --- DTOs ----------------------------------------------------------------------------------------------------------

export async function toMonitorDTOs(rows: MonitorRow[]): Promise<MonitorDTO[]> {
  if (!rows.length) return []
  const ids = rows.map((r) => r.id)
  const now = Date.now()
  const [day, month] = await Promise.all([uptimeSince(ids, now - DAY), uptimeSince(ids, now - 30 * DAY)])
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    publicName: r.publicName,
    group: r.group,
    type: r.type,
    url: r.url,
    method: r.method,
    hasHeaders: !!r.headers,
    statusMin: r.statusMin,
    statusMax: r.statusMax,
    keyword: r.keyword,
    keywordAbsent: r.keywordAbsent,
    timeoutMs: r.timeoutMs,
    intervalSec: r.intervalSec,
    confirmAfter: r.confirmAfter,
    degradedMs: r.degradedMs,
    public: r.public,
    enabled: r.enabled,
    channelIds: r.channelIds,
    remindMinutes: r.remindMinutes,
    state: r.state,
    degraded: isDegraded(r),
    stateSince: r.stateSince,
    lastCheckAt: r.lastCheckAt,
    lastMs: r.lastMs,
    lastError: r.lastError,
    uptime24h: day.get(r.id) ?? null,
    uptime30d: month.get(r.id) ?? null,
  }))
}

function isDegraded(r: MonitorRow) {
  return r.state === 'up' && ((r.degradedMs !== null && (r.lastMs ?? 0) > r.degradedMs) || r.failStreak > 0)
}

/** Uptime (0–1) per monitor since `from`: finished hours from the hourly rollup, the current hour from raw checks. */
async function uptimeSince(ids: number[], from: number) {
  const hourStart = Math.floor(Date.now() / HOUR) * HOUR
  const [hourly, raw] = await Promise.all([
    db
      .select({ id: schema.monitorHourly.monitorId, checks: sql<number>`sum(${schema.monitorHourly.checks})`, failures: sql<number>`sum(${schema.monitorHourly.failures})` })
      .from(schema.monitorHourly)
      .where(and(inList(schema.monitorHourly.monitorId, ids), gte(schema.monitorHourly.bucket, Math.floor(from / HOUR) * HOUR), lt(schema.monitorHourly.bucket, hourStart)))
      .groupBy(schema.monitorHourly.monitorId),
    db
      .select({ id: schema.monitorChecks.monitorId, checks: sql<number>`count(*)`, failures: sql<number>`sum(case when ${schema.monitorChecks.ok} then 0 else 1 end)` })
      .from(schema.monitorChecks)
      .where(and(inList(schema.monitorChecks.monitorId, ids), gte(schema.monitorChecks.at, new Date(hourStart))))
      .groupBy(schema.monitorChecks.monitorId),
  ])
  const totals = new Map<number, { checks: number; failures: number }>()
  for (const r of [...hourly, ...raw]) {
    const t = totals.get(r.id) ?? { checks: 0, failures: 0 }
    totals.set(r.id, { checks: t.checks + Number(r.checks), failures: t.failures + Number(r.failures ?? 0) })
  }
  return new Map([...totals].filter(([, t]) => t.checks > 0).map(([id, t]) => [id, (t.checks - t.failures) / t.checks]))
}

/** Per-day uptime for the last `days` days (oldest first): daily rollups, hourly for recent days, raw for this hour. */
export async function dailyBars(ids: number[], days = 90) {
  const today = Math.floor(Date.now() / DAY) * DAY
  const from = today - (days - 1) * DAY
  const [daily, hourly, raw, outages] = await Promise.all([
    db.select().from(schema.monitorDaily).where(and(inList(schema.monitorDaily.monitorId, ids), gte(schema.monitorDaily.bucket, from))),
    db.select().from(schema.monitorHourly).where(and(inList(schema.monitorHourly.monitorId, ids), gte(schema.monitorHourly.bucket, today - 2 * DAY))),
    db
      .select({ id: schema.monitorChecks.monitorId, checks: sql<number>`count(*)`, failures: sql<number>`sum(case when ${schema.monitorChecks.ok} then 0 else 1 end)` })
      .from(schema.monitorChecks)
      .where(and(inList(schema.monitorChecks.monitorId, ids), gte(schema.monitorChecks.at, new Date(Math.floor(Date.now() / HOUR) * HOUR))))
      .groupBy(schema.monitorChecks.monitorId),
    db
      .select()
      .from(schema.monitorOutages)
      .where(and(inList(schema.monitorOutages.monitorId, ids), or(isNull(schema.monitorOutages.endedAt), gte(schema.monitorOutages.endedAt, new Date(from)))))
      .orderBy(asc(schema.monitorOutages.startedAt)),
  ])
  const result = new Map<number, MonitorDayDTO[]>()
  for (const id of ids) {
    const byDay = new Map<number, { checks: number; failures: number }>()
    const add = (bucket: number, checks: number, failures: number) => {
      const t = byDay.get(bucket) ?? { checks: 0, failures: 0 }
      byDay.set(bucket, { checks: t.checks + checks, failures: t.failures + failures })
    }
    const rolledDays = new Set(daily.filter((d) => d.monitorId === id).map((d) => d.bucket))
    for (const d of daily) if (d.monitorId === id) add(d.bucket, d.checks, d.failures)
    // Days not rolled up yet (today, yesterday until the daily job runs) come from hourly rows.
    for (const h of hourly) if (h.monitorId === id && !rolledDays.has(Math.floor(h.bucket / DAY) * DAY)) add(Math.floor(h.bucket / DAY) * DAY, h.checks, h.failures)
    const r = raw.find((x) => x.id === id)
    if (r) add(today, Number(r.checks), Number(r.failures ?? 0))
    const bars: MonitorDayDTO[] = []
    for (let day = from; day <= today; day += DAY) {
      const t = byDay.get(day)
      const down = outages
        .filter((o) => o.monitorId === id)
        .reduce((ms, o) => {
          const start = Math.max(o.startedAt.getTime(), day)
          const end = Math.min(o.endedAt?.getTime() ?? Date.now(), day + DAY)
          return end > start ? ms + (end - start) : ms
        }, 0)
      bars.push({ day: new Date(day).toISOString().slice(0, 10), uptime: t && t.checks ? (t.checks - t.failures) / t.checks : null, downMinutes: Math.round(down / 60_000) })
    }
    result.set(id, bars)
  }
  return result
}

// --- checking ------------------------------------------------------------------------------------------------------

interface CheckResult {
  ok: boolean
  status: number | null
  ms: number
  error: string | null
}

/** One HTTP check. Redirects are followed by hand (up to 5), each address checked like a webhook's. */
export async function runCheck(m: Pick<MonitorRow, 'url' | 'method' | 'headers' | 'statusMin' | 'statusMax' | 'type' | 'keyword' | 'keywordAbsent' | 'timeoutMs'>): Promise<CheckResult> {
  const started = Date.now()
  const headers: Record<string, string> = { 'user-agent': 'Ticketer-Monitor/1', ...(m.headers ? (JSON.parse((await decryptSecret(m.headers)) ?? '{}') as Record<string, string>) : {}) }
  const signal = AbortSignal.timeout(m.timeoutMs)
  try {
    let url = m.url
    let response: Response | null = null
    for (let hop = 0; hop <= 5; hop++) {
      const problem = await webhookUrlProblem(url)
      if (problem) return { ok: false, status: null, ms: Date.now() - started, error: problem }
      response = await fetch(url, { method: m.method, headers, redirect: 'manual', signal })
      if (response.status < 300 || response.status >= 400 || !response.headers.get('location')) break
      if (hop === 5) return { ok: false, status: response.status, ms: Date.now() - started, error: 'Too many redirects' }
      url = new URL(response.headers.get('location')!, url).toString()
      await response.body?.cancel()
    }
    const status = response!.status
    const inRange = status >= m.statusMin && status <= m.statusMax
    if (!inRange) {
      await response!.body?.cancel()
      return { ok: false, status, ms: Date.now() - started, error: `Answered ${status}` }
    }
    if (m.type === 'keyword' && m.keyword) {
      const body = (await response!.text()).slice(0, 1_000_000)
      const found = body.includes(m.keyword)
      const ms = Date.now() - started
      if (found === m.keywordAbsent) return { ok: false, status, ms, error: m.keywordAbsent ? `Found “${m.keyword}”` : `“${m.keyword}” not found` }
      return { ok: true, status, ms, error: null }
    }
    await response!.body?.cancel()
    return { ok: true, status, ms: Date.now() - started, error: null }
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    return { ok: false, status: null, ms: Date.now() - started, error: timedOut ? `No answer within ${m.timeoutMs / 1000} s` : error instanceof Error ? error.message.slice(0, 200) : String(error) }
  }
}

/** Records a check and moves the monitor's state; alerts and events on changes. */
async function applyCheck(event: H3Event, m: MonitorRow, r: CheckResult) {
  const now = new Date()
  await db.insert(schema.monitorChecks).values({ monitorId: m.id, at: now, ok: r.ok, status: r.status, ms: r.ms, error: r.error })
  const failStreak = r.ok ? 0 : m.failStreak + 1
  let state = m.state
  let stateSince = m.stateSince
  let change: 'down' | 'up' | null = null
  if (r.ok && m.state !== 'up') {
    change = m.state === 'down' ? 'up' : null
    state = 'up'
    stateSince = now
  } else if (!r.ok && m.state !== 'down' && failStreak >= m.confirmAfter) {
    change = 'down'
    state = 'down'
    stateSince = now
  }
  const remind = state === 'down' && !change && m.remindMinutes && m.lastAlertAt && now.getTime() - m.lastAlertAt.getTime() >= m.remindMinutes * 60_000
  await db
    .update(schema.monitors)
    .set({
      state,
      stateSince,
      failStreak,
      lastCheckAt: now,
      // A managed plan's shortest interval applies to monitors set up before the plan changed, too.
      nextCheckAt: new Date(now.getTime() + (await effectiveMonitorInterval(event, m.intervalSec)) * 1000 - 5000),
      lastMs: r.ms,
      lastError: r.error,
      ...(change || remind ? { lastAlertAt: now } : {}),
    })
    .where(eq(schema.monitors.id, m.id))

  if (change === 'down') {
    await db.insert(schema.monitorOutages).values({ monitorId: m.id, startedAt: now, error: r.error })
  } else if (change === 'up') {
    await db.update(schema.monitorOutages).set({ endedAt: now }).where(and(eq(schema.monitorOutages.monitorId, m.id), isNull(schema.monitorOutages.endedAt)))
  }
  if (change || remind) {
    const kind = change ?? 'reminder'
    const since = m.stateSince ?? now
    const alert: MonitorAlert = {
      kind,
      monitor: { id: m.id, name: m.name, url: m.url },
      error: r.error,
      status: r.status,
      since: (kind === 'up' ? since : (stateSince ?? now)).toISOString(),
      downFor: kind === 'up' ? Math.round((now.getTime() - since.getTime()) / 60_000) : kind === 'reminder' ? Math.round((now.getTime() - since.getTime()) / 60_000) : 0,
      link: (await knownPublicUrl('/monitoring')) ?? sitePath('/monitoring'),
    }
    if (change) {
      await recordEvent(event, `monitor.${change}`, { type: 'monitor', id: String(m.id) }, { id: m.id, name: m.name, public: m.public, error: r.error, status: r.status, since: alert.since, downMinutes: alert.downFor }, { type: 'system', id: null, name: 'Monitoring' })
    }
    const results = await sendAlerts(event, m.channelIds, alert)
    const failed = results.filter((c) => !c.ok)
    log.info(`monitor ${kind}`, { monitor: m.id, error: r.error })
    if (change) {
      // Channels that missed it get it again on later runs (retryAlerts); the others aren't sent it twice. A new
      // alert replaces one still being retried: once the monitor is back up, "it's down" is old news.
      const alertRetry: MonitorRow['alertRetry'] = failed.length
        ? { alert: { ...alert, kind: change }, channelIds: failed.map((c) => c.id), attempts: 1, nextAt: retryAt(now.getTime(), 1) }
        : null
      if (alertRetry || m.alertRetry) await db.update(schema.monitors).set({ alertRetry }).where(eq(schema.monitors.id, m.id))

      // In the app too, so an outage reaches the team even with no channel set up or working. Down and up only:
      // reminders are for the channels, and would flood the notification list.
      await notify(event, await staffIds(), {
        type: 'monitor',
        message: change === 'down' ? `${m.name} is down${r.error ? `: ${r.error}` : ''}` : `${m.name} is back up after ${alert.downFor} min`,
        link: '/monitoring',
      })
    }
    // A channel that can't deliver the down alert is worth fixing before the next outage, and only admins can. Once
    // per outage: retries don't notify again.
    if (change === 'down' && failed.length) {
      const names = failed.map((c) => `“${c.name}”`).join(', ')
      await notify(event, await adminIds(), {
        type: 'monitor',
        message: `${failed.length === 1 ? 'Alert channel' : 'Alert channels'} ${names} couldn’t send that ${m.name} is down; Ticketer will retry.${failed.length === 1 ? ` ${failed[0]!.error}` : ''}`,
        link: '/monitoring?tab=channels',
      })
    }
  }
  return change
}

/**
 * Sends down and up alerts again to the channels that couldn't take them, until each has it or `ALERT_ATTEMPTS` is
 * reached. Runs before the checks, so a check that changes the state replaces the alert afterwards.
 */
async function retryAlerts(event: H3Event) {
  const now = Date.now()
  const pending = await db.select().from(schema.monitors).where(isNotNull(schema.monitors.alertRetry))
  for (const m of pending) {
    const retry = m.alertRetry!
    if (retry.nextAt > now) continue
    // Channels taken off the monitor since are dropped, and so is the alert once the monitor is paused or, for a down
    // alert, no longer down.
    const channelIds = retry.channelIds.filter((id) => m.channelIds.includes(id))
    const stale = !m.enabled || (retry.alert.kind === 'down' && m.state !== 'down')
    const results = stale ? [] : await sendAlerts(event, channelIds, retry.alert)
    const failed = results.filter((c) => !c.ok).map((c) => c.id)
    const attempts = retry.attempts + 1
    const next = failed.length && attempts < ALERT_ATTEMPTS ? { ...retry, channelIds: failed, attempts, nextAt: retryAt(now, attempts) } : null
    if (failed.length && !next) log.warn('alert retries used up', { monitor: m.id, kind: retry.alert.kind, channels: failed })
    else if (results.length) log.info('alert retried', { monitor: m.id, kind: retry.alert.kind, attempt: attempts, failed: failed.length })
    await db.update(schema.monitors).set({ alertRetry: next }).where(eq(schema.monitors.id, m.id))
  }
}

/** The every-minute job: retries alerts that didn't go out, then checks every monitor that's due. */
export async function checkDueMonitors(event: H3Event) {
  try {
    await retryAlerts(event)
  } catch (error) {
    log.error('alert retries failed', error instanceof Error ? error.message : String(error))
  }
  const now = new Date()
  const due = await db
    .select()
    .from(schema.monitors)
    .where(and(eq(schema.monitors.enabled, true), or(isNull(schema.monitors.nextCheckAt), lte(schema.monitors.nextCheckAt, now))))
    .orderBy(asc(schema.monitors.nextCheckAt))
    .limit(MAX_PER_RUN)
  let changes = 0
  for (let i = 0; i < due.length; i += PARALLEL) {
    await Promise.all(
      due.slice(i, i + PARALLEL).map(async (m) => {
        try {
          if (await applyCheck(event, m, await runCheck(m))) changes++
        } catch (error) {
          log.error('check failed', { monitor: m.id, error: error instanceof Error ? error.message : String(error) })
        }
      }),
    )
  }
  if (now.getUTCMinutes() === 5) await rollUp()
  return { checked: due.length, changes }
}

/** Hourly rollups of the last two days, daily rollups of the last three, then retention. Safe to run again. */
export async function rollUp() {
  const now = Date.now()
  const hourStart = Math.floor(now / HOUR) * HOUR
  const today = Math.floor(now / DAY) * DAY
  await db.run(sql`
    INSERT INTO monitor_hourly (monitor_id, bucket, checks, failures, total_ms, max_ms)
    SELECT monitor_id, (at / ${HOUR}) * ${HOUR}, count(*), sum(CASE WHEN ok THEN 0 ELSE 1 END), coalesce(sum(ms), 0), coalesce(max(ms), 0)
    FROM monitor_checks WHERE at >= ${hourStart - 2 * DAY} AND at < ${hourStart}
    GROUP BY monitor_id, (at / ${HOUR})
    ON CONFLICT (monitor_id, bucket) DO UPDATE SET checks = excluded.checks, failures = excluded.failures, total_ms = excluded.total_ms, max_ms = excluded.max_ms`)
  await db.run(sql`
    INSERT INTO monitor_daily (monitor_id, bucket, checks, failures, total_ms, max_ms)
    SELECT monitor_id, (bucket / ${DAY}) * ${DAY}, sum(checks), sum(failures), sum(total_ms), max(max_ms)
    FROM monitor_hourly WHERE bucket >= ${today - 3 * DAY} AND bucket < ${today}
    GROUP BY monitor_id, (bucket / ${DAY})
    ON CONFLICT (monitor_id, bucket) DO UPDATE SET checks = excluded.checks, failures = excluded.failures, total_ms = excluded.total_ms, max_ms = excluded.max_ms`)
  await db.delete(schema.monitorChecks).where(lt(schema.monitorChecks.at, new Date(now - RAW_DAYS * DAY)))
  await db.delete(schema.monitorHourly).where(lt(schema.monitorHourly.bucket, now - HOURLY_DAYS * DAY))
}

/** The last checks and outages of one monitor, for its page. */
export async function monitorDetail(id: number) {
  const [checks, outages] = await Promise.all([
    db.select().from(schema.monitorChecks).where(and(eq(schema.monitorChecks.monitorId, id), gte(schema.monitorChecks.at, new Date(Date.now() - DAY)))).orderBy(asc(schema.monitorChecks.at)),
    db.select().from(schema.monitorOutages).where(eq(schema.monitorOutages.monitorId, id)).orderBy(desc(schema.monitorOutages.startedAt)).limit(20),
  ])
  return {
    checks: checks.map((c) => ({ at: c.at, ok: c.ok, ms: c.ms, status: c.status, error: c.error })),
    outages: outages.map((o) => ({ startedAt: o.startedAt, endedAt: o.endedAt, error: o.error })),
  }
}

// --- public --------------------------------------------------------------------------------------------------------

/** What the status page shows: public monitors under their public names. Never addresses or errors. */
export async function publicServices(): Promise<PublicServiceDTO[]> {
  const rows = await db.select().from(schema.monitors).where(and(eq(schema.monitors.public, true), eq(schema.monitors.enabled, true))).orderBy(asc(schema.monitors.position), asc(schema.monitors.id))
  if (!rows.length) return []
  const bars = await dailyBars(rows.map((r) => r.id))
  return rows.map((r) => {
    const days = bars.get(r.id) ?? []
    const known = days.filter((d) => d.uptime !== null)
    return {
      id: r.id,
      name: r.publicName || r.name,
      group: r.group,
      state: r.state === 'down' ? 'down' : r.state === 'pending' ? 'pending' : isDegraded(r) ? 'degraded' : 'up',
      uptime90d: known.length ? known.reduce((s, d) => s + d.uptime!, 0) / known.length : null,
      days,
    }
  })
}

/**
 * A monitor's settings for the audit log: compared to find what changed. The address, headers and keyword are compared
 * but their values aren't kept (the allowlist in shared/utils/audit.ts leaves them out): they can carry credentials.
 */
export function monitorAuditView(row: typeof schema.monitors.$inferSelect) {
  const { name, publicName, group, type, url, method, headers, statusMin, statusMax, keyword, keywordAbsent, timeoutMs, intervalSec, confirmAfter, degradedMs, public: isPublic, enabled, channelIds, remindMinutes } = row
  return { name, publicName, group, type, url, method, headers, statusMin, statusMax, keyword, keywordAbsent, timeoutMs, intervalSec, confirmAfter, degradedMs, public: isPublic, enabled, channelIds, remindMinutes }
}
