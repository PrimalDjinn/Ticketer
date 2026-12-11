import type { H3Event } from 'h3'
import { and, count, eq, gt, inArray, isNotNull, lt, max, ne } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * Urgent tickets on alert channels (rfcs/0004-urgent-paging.md, phase 1), and the decision that also opens the
 * ticket's page for people's own channels (phase 2, utils/pages/). A ticket opened as, or raised to, Urgent or
 * Emergency pages the channels whose rule takes it, once per ticket and level. Urgency chosen by the team always pages;
 * customers' is capped, and guests' pages only when an admin allows it. Each channel takes at most
 * `CHANNEL_PAGE_LIMIT` pages in `CHANNEL_WINDOW_MS`, then one summary. Decisions are in shared/utils/paging.ts.
 *
 * Also the outbound heartbeat: a URL the every-minute job calls, so an outside service notices when Tenzi stops.
 */
const log = useLogger('paging')
const HOUR = 3_600_000
const DAY = 86_400_000
const HEARTBEAT_TIMEOUT_MS = 5000

// --- settings --------------------------------------------------------------------------------------------------------

/** Phase 2 (personal pages): reminders, escalation and personal channels. Validated the same way when stored and sent. */
const pageRules = {
  remindCriticalMinutes: z.number().int().min(0).max(120).optional(),
  remindUrgentMinutes: z.number().int().min(0).max(240).optional(),
  escalation: z.boolean().optional(),
  escalateMinutes: z.number().int().min(1).max(240).optional(),
  /** People may choose Standard content for their own channels. */
  personalStandard: z.boolean().optional(),
  /** Signed acknowledge and resolve links work without signing in (from a lock screen, an ntfy button). */
  linksWithoutSignIn: z.boolean().optional(),
  /** Personal ntfy topics must be on this server (an origin), or anywhere when null. */
  ntfyServer: z.string().trim().url().max(200).nullable().optional(),
}
export const PAGE_RULE_KEYS = Object.keys(pageRules) as (keyof typeof pageRules)[]

const stored = z.object({
  guestTickets: z.boolean().optional(),
  customerPerHour: z.number().int().min(0).max(100).optional(),
  customerPerDay: z.number().int().min(0).max(1000).optional(),
  customersPerHour: z.number().int().min(0).max(1000).optional(),
  ...pageRules,
  /** The URL is encrypted: ping URLs often hold a token. */
  heartbeat: z
    .object({ url: z.string(), method: z.enum(['GET', 'POST']) })
    .nullable()
    .optional(),
})
const heartbeatStatus = z.object({ at: z.number(), ok: z.boolean(), error: z.string().nullable() })

export const pagingSettingsBody = z.object({
  guestTickets: z.boolean().optional(),
  customerPerHour: z.number().int().min(0).max(100).optional(),
  customerPerDay: z.number().int().min(0).max(1000).optional(),
  customersPerHour: z.number().int().min(0).max(1000).optional(),
  ...pageRules,
  /** null removes it; without `url`, keeps the stored address and changes the method. */
  heartbeat: z
    .object({ url: z.string().trim().url().max(2000).optional(), method: z.enum(['GET', 'POST']).default('GET') })
    .nullable()
    .optional(),
})

export async function readPagingSettings() {
  const s = (await getSetting('paging', stored)) ?? {}
  const caps: PagingCaps = {
    guestTickets: s.guestTickets ?? DEFAULT_PAGING_CAPS.guestTickets,
    customerPerHour: s.customerPerHour ?? DEFAULT_PAGING_CAPS.customerPerHour,
    customerPerDay: s.customerPerDay ?? DEFAULT_PAGING_CAPS.customerPerDay,
    customersPerHour: s.customersPerHour ?? DEFAULT_PAGING_CAPS.customersPerHour,
  }
  return { caps, heartbeat: s.heartbeat ?? null, timing: pageTimingOf(s), personal: personalRulesOf(s) }
}

type StoredPaging = z.output<typeof stored>

function pageTimingOf(s: StoredPaging): PageTiming {
  return {
    remindCriticalMinutes: s.remindCriticalMinutes ?? DEFAULT_PAGE_TIMING.remindCriticalMinutes,
    remindUrgentMinutes: s.remindUrgentMinutes ?? DEFAULT_PAGE_TIMING.remindUrgentMinutes,
    escalation: s.escalation ?? DEFAULT_PAGE_TIMING.escalation,
    escalateMinutes: s.escalateMinutes ?? DEFAULT_PAGE_TIMING.escalateMinutes,
  }
}

function personalRulesOf(s: StoredPaging) {
  return {
    personalStandard: s.personalStandard ?? true,
    linksWithoutSignIn: s.linksWithoutSignIn ?? true,
    ntfyServer: s.ntfyServer ?? null,
  }
}

/** For Settings > Paging settings: never the heartbeat address itself, only its host. */
export async function pagingSettingsDTO() {
  const { caps, heartbeat, timing, personal } = await readPagingSettings()
  const url = heartbeat ? await decryptSecret(heartbeat.url) : null
  return {
    ...caps,
    ...timing,
    ...personal,
    telegram: await telegramStatus(),
    heartbeat: heartbeat && url ? { host: hostOf(url), method: heartbeat.method } : null,
    heartbeatStatus: heartbeat ? ((await getSetting('paging_heartbeat', heartbeatStatus)) ?? null) : null,
  }
}

function hostOf(url: string) {
  try {
    return new URL(url).host
  } catch {
    return '—'
  }
}

/** Saves the settings and returns what changed, for the audit log (the address as a changed name only). */
export async function savePagingSettings(input: z.output<typeof pagingSettingsBody>) {
  const before = (await getSetting('paging', stored)) ?? {}
  const next = { ...before }
  for (const key of [
    'guestTickets',
    'customerPerHour',
    'customerPerDay',
    'customersPerHour',
    ...PAGE_RULE_KEYS,
  ] as const) {
    if (input[key] !== undefined) (next as Record<string, unknown>)[key] = input[key]
  }
  if (input.heartbeat === null) next.heartbeat = null
  else if (input.heartbeat) {
    if (input.heartbeat.url) {
      const problem = await webhookUrlProblem(input.heartbeat.url)
      if (problem) throw createError({ status: 400, message: problem })
      next.heartbeat = { url: await encryptSecret(input.heartbeat.url), method: input.heartbeat.method }
    } else if (before.heartbeat) next.heartbeat = { ...before.heartbeat, method: input.heartbeat.method }
    else throw createError({ status: 400, message: 'Give the heartbeat address' })
  }
  await setSetting('paging', next)
  if (input.heartbeat !== undefined) await deleteSetting('paging_heartbeat')
  const view = (s: typeof before) => ({
    guestTickets: s.guestTickets ?? DEFAULT_PAGING_CAPS.guestTickets,
    customerPerHour: s.customerPerHour ?? DEFAULT_PAGING_CAPS.customerPerHour,
    customerPerDay: s.customerPerDay ?? DEFAULT_PAGING_CAPS.customerPerDay,
    customersPerHour: s.customersPerHour ?? DEFAULT_PAGING_CAPS.customersPerHour,
    ...pageTimingOf(s),
    ...personalRulesOf(s),
    heartbeat: !!s.heartbeat,
    heartbeatMethod: s.heartbeat?.method ?? null,
    // Compared encrypted: a new address shows as changed, its value is never kept.
    heartbeatUrl: s.heartbeat?.url ?? null,
  })
  return auditChanges(view(before), view(next))
}

// --- heartbeat -------------------------------------------------------------------------------------------------------

/**
 * Calls the heartbeat URL, if one is set, after the every-minute job ran. Failures are logged and shown on the settings
 * page, never alerted: the service at the other end is the alarm. The status is written when it changes, or every 10
 * minutes, rather than every minute.
 */
export async function pingHeartbeat(): Promise<{ ok: boolean; error: string | null } | null> {
  const { heartbeat } = await readPagingSettings()
  if (!heartbeat) return null
  const url = await decryptSecret(heartbeat.url)
  if (!url) return null
  let error: string | null = null
  try {
    const problem = await webhookUrlProblem(url)
    if (problem) throw new Error(problem)
    const response = await fetch(url, {
      method: heartbeat.method,
      redirect: 'manual',
      signal: AbortSignal.timeout(HEARTBEAT_TIMEOUT_MS),
      headers: { 'user-agent': 'Tenzi-Heartbeat/1' },
      ...(heartbeat.method === 'POST' ? { body: '' } : {}),
    })
    await response.body?.cancel()
    if (!response.ok) error = `Answered ${response.status}`
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
    error = timedOut
      ? `No answer within ${HEARTBEAT_TIMEOUT_MS / 1000} s`
      : e instanceof Error
        ? e.message.slice(0, 200)
        : String(e)
  }
  if (error) log.warn('heartbeat failed', { host: hostOf(url), error })
  const previous = await getSetting('paging_heartbeat', heartbeatStatus)
  const now = Date.now()
  if (!previous || previous.ok !== !error || previous.error !== error || now - previous.at >= 10 * 60_000) {
    await setSetting('paging_heartbeat', { at: now, ok: !error, error })
  }
  return { ok: !error, error }
}

// --- paging ----------------------------------------------------------------------------------------------------------

type TicketRow = typeof schema.tickets.$inferSelect

/** A guest's network address, hashed: enough to count their pages, without keeping the address. */
async function hashed(value: string) {
  // The prefix keeps the project's former name: changing it would change the stored hashes.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ticketer-paging:${value}`))
  return [...new Uint8Array(digest).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Pages alert channels about a ticket opened as, or raised to, Urgent or Emergency. `by: 'team'` is a person on the team
 * (or an automation or app acting as one) raising it; `by: 'creator'` is whoever opened it, judged by their account.
 * Sends in the background; never throws.
 */
export async function pageTicket(
  event: H3Event,
  ticket: TicketRow,
  options: { previous: TicketUrgency | null; by: 'team' | 'creator' },
) {
  try {
    await page(event, ticket, options)
  } catch (error) {
    log.error('paging failed', { ticket: ticket.id, error: error instanceof Error ? error.message : String(error) })
  }
}

async function page(
  event: H3Event,
  ticket: TicketRow,
  options: { previous: TicketUrgency | null; by: 'team' | 'creator' },
) {
  const urgency = ticket.urgency
  if (!isPageableChange(urgency, options.previous)) return
  const channels = (
    await db
      .select()
      .from(schema.alertChannels)
      .where(and(eq(schema.alertChannels.enabled, true), ne(schema.alertChannels.tickets, 'off')))
  ).filter((c) => channelTakesTicket(c.tickets, urgency))

  const creator = ticket.creatorId
    ? await db.query.users.findFirst({
        where: eq(schema.users.id, ticket.creatorId),
        columns: { id: true, name: true, displayName: true, isGuest: true, role: true },
      })
    : null
  let source: PageSource = 'team'
  let requester: string | null = null
  if (options.by === 'creator' && !isInternal(creator)) {
    source = creator?.isGuest ? 'guest' : 'customer'
    const ip = clientIp(event)
    requester =
      source === 'guest'
        ? ip
          ? `ip:${await hashed(ip)}`
          : `user:${creator!.id}`
        : creator
          ? `user:${creator.id}`
          : `ticket:${ticket.id}`
  }

  const { caps } = await readPagingSettings()
  const now = Date.now()
  let outcome: PageOutcome = 'paged'
  if (source !== 'team') {
    const pages = schema.ticketPages
    const paged = eq(pages.outcome, 'paged')
    const [[hour], [day], [customers]] = await Promise.all([
      db
        .select({ n: count() })
        .from(pages)
        .where(and(eq(pages.requester, requester!), paged, gt(pages.createdAt, new Date(now - HOUR)))),
      db
        .select({ n: count() })
        .from(pages)
        .where(and(eq(pages.requester, requester!), paged, gt(pages.createdAt, new Date(now - DAY)))),
      db
        .select({ n: count() })
        .from(pages)
        .where(and(inArray(pages.source, ['customer', 'guest']), paged, gt(pages.createdAt, new Date(now - HOUR)))),
    ])
    outcome = customerPageOutcome(source, caps, {
      requesterHour: hour?.n ?? 0,
      requesterDay: day?.n ?? 0,
      customersHour: customers?.n ?? 0,
    })
  }

  // Once per ticket and level: a level already paged stays paged; one held back can still page later (raised again by
  // the team, say).
  const [recorded] = await db
    .insert(schema.ticketPages)
    .values({ ticketId: ticket.id, urgency, source, requester, outcome, createdAt: new Date(now) })
    .onConflictDoUpdate({
      target: [schema.ticketPages.ticketId, schema.ticketPages.urgency],
      set: { source, requester, outcome, createdAt: new Date(now) },
      setWhere: ne(schema.ticketPages.outcome, 'paged'),
    })
    .returning()
  if (!recorded) return
  log.info('ticket page', { ticket: ticket.id, urgency, source, outcome })
  // People's own channels (utils/pages/): the ticket's page, or a held one for Page the team.
  await pageTicketPeople(event, ticket, { outcome, source, raisedFrom: options.previous })
  if (outcome === 'guest' || !channels.length) return

  const ticketsLink = publicUrl(event, '/tickets')
  if (outcome === 'capped') {
    // One summary an hour per channel, however many tickets are held back.
    const recent = await db
      .select({ channelId: schema.alertDeliveries.channelId })
      .from(schema.alertDeliveries)
      .where(
        and(
          inList(
            schema.alertDeliveries.channelId,
            channels.map((c) => c.id),
          ),
          eq(schema.alertDeliveries.kind, 'summary'),
          eq(schema.alertDeliveries.subject, 'capped'),
          gt(schema.alertDeliveries.createdAt, new Date(now - HOUR)),
        ),
      )
    const told = new Set(recent.map((r) => r.channelId))
    const alert: SummaryAlert = { kind: 'summary', reason: 'capped', count: 1, until: null, link: ticketsLink }
    const rows = await queueDeliveries(
      channels
        .filter((c) => !told.has(c.id))
        .map((c) => ({ channelId: c.id, kind: 'summary' as const, subject: 'capped', alert })),
    )
    sendInBackground(event, rows, 'a summary of urgent tickets')
    return
  }

  // Each channel's limit: pages in the window, and whether it's paused.
  const since = new Date(now - CHANNEL_WINDOW_MS)
  const ids = channels.map((c) => c.id)
  const [recent, pauses] = await Promise.all([
    db
      .select({ channelId: schema.alertDeliveries.channelId, n: count() })
      .from(schema.alertDeliveries)
      .where(
        and(
          inList(schema.alertDeliveries.channelId, ids),
          inArray(schema.alertDeliveries.kind, ['ticket', 'summary']),
          inArray(schema.alertDeliveries.status, ['pending', 'sent', 'failed']),
          gt(schema.alertDeliveries.createdAt, since),
        ),
      )
      .groupBy(schema.alertDeliveries.channelId),
    db
      .select({ channelId: schema.alertDeliveries.channelId, at: max(schema.alertDeliveries.createdAt) })
      .from(schema.alertDeliveries)
      .where(
        and(
          inList(schema.alertDeliveries.channelId, ids),
          eq(schema.alertDeliveries.kind, 'summary'),
          eq(schema.alertDeliveries.subject, 'pause'),
          gt(schema.alertDeliveries.createdAt, since),
        ),
      )
      .groupBy(schema.alertDeliveries.channelId),
  ])
  const reporter = creator ? displayName(creator) : null
  const link = publicUrl(event, ticketLink(ticket))
  const queue: NewDelivery[] = []
  for (const c of channels) {
    const pausedAt = pauses.find((p) => p.channelId === c.id)?.at
    const decision = channelPageDecision({
      recentPages: recent.find((r) => r.channelId === c.id)?.n ?? 0,
      pausedAt: pausedAt ? new Date(pausedAt).getTime() : null,
      now,
    })
    const alert = ticketAlertFor(c.contentLevel, { ...ticket, reporter }, urgency, options.previous !== null, link)
    if (decision === 'pause') {
      const summary: SummaryAlert = {
        kind: 'summary',
        reason: 'pause',
        count: 1,
        until: new Date(now + CHANNEL_WINDOW_MS).toISOString(),
        link: ticketsLink,
      }
      queue.push({ channelId: c.id, kind: 'summary', subject: 'pause', alert: summary })
    }
    // The page that starts a pause is the summary's "1 more"; later ones are held for the summary when it ends.
    const status = decision === 'send' ? 'pending' : decision === 'hold' ? 'held' : 'skipped'
    queue.push({
      channelId: c.id,
      kind: 'ticket',
      subject: `ticket:${ticket.id}`,
      alert,
      status,
      note: decision === 'pause' ? 'In the pause summary' : undefined,
    })
  }
  sendInBackground(event, await queueDeliveries(queue), `a page for an ${urgency} ticket`)
}

/** First tries after the response; failures go to the job's retries, and admins hear once an hour per channel. */
function sendInBackground(event: H3Event, rows: (typeof schema.alertDeliveries.$inferSelect)[], what: string) {
  if (!rows.some((r) => r.status === 'pending')) return
  event.waitUntil(
    sendDeliveries(event, rows)
      .then((results) => noticeChannelFailures(event, results, what))
      .catch((error) => log.error('sending pages failed', error instanceof Error ? error.message : String(error))),
  )
}

/** Housekeeping (hourly): who asked is only needed for the daily cap. */
export async function pruneTicketPages() {
  await db
    .update(schema.ticketPages)
    .set({ requester: null })
    .where(
      and(isNotNull(schema.ticketPages.requester), lt(schema.ticketPages.createdAt, new Date(Date.now() - 2 * DAY))),
    )
}
