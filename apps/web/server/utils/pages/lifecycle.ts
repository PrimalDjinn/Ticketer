import type { H3Event } from 'h3'
import { and, asc, eq, inArray, isNotNull, lte, ne, or } from 'drizzle-orm'
import { ulid } from 'ulid'
import { db, schema } from 'hub:db'
import type { PageAction } from './codes'
import type { NewPageDelivery, PageRow } from './delivery'

/**
 * Pages (rfcs/0004-urgent-paging.md, phase 2): urgent tickets, monitors going down and **Page the team** open a page,
 * one per subject (`ticket:<id>`, `monitor:<id>`). A page is routed to people by their preferences, delivered to
 * their own channels (utils/pages/delivery.ts), repeated until someone acknowledges it, and escalated to every admin
 * when nobody does in time. The first acknowledgement wins and everyone paged hears who took it. It resolves when its
 * subject does (the ticket resolved or closed, the monitor up), or when someone selects **Resolve** or **Not urgent**.
 * Each step is in the page's timeline (`page_log`) and recorded as a `page.*` event for webhooks.
 */
const log = useLogger('pages')
const RANK: Record<PageSeverity, number> = { urgent: 1, critical: 2 }
/** Pages one job run may escalate or remind: their deliveries count toward Workers' subrequest limit. */
const PAGES_PER_RUN = 20
const DELIVERIES_PER_RUN = 50

export type PageActor = { id: string; name: string }

// --- DTOs ------------------------------------------------------------------------------------------------------------

export async function toPageDTOs(rows: PageRow[]): Promise<PageDTO[]> {
  if (!rows.length) return []
  const ticketIds = rows.filter((r) => r.subjectType === 'ticket').map((r) => Number(r.subjectId))
  const monitorIds = rows.filter((r) => r.subjectType === 'monitor').map((r) => Number(r.subjectId))
  const userIds = rows
    .flatMap((r) => [r.openedById, r.acknowledgedById, r.resolvedById])
    .filter((x): x is string => !!x)
  const [tickets, monitors, users, people] = await Promise.all([
    ticketIds.length
      ? db
          .select({ id: schema.tickets.id, title: schema.tickets.title, info: schema.tickets.info })
          .from(schema.tickets)
          .where(inList(schema.tickets.id, ticketIds))
      : [],
    monitorIds.length
      ? db
          .select({ id: schema.monitors.id, name: schema.monitors.name })
          .from(schema.monitors)
          .where(inList(schema.monitors.id, monitorIds))
      : [],
    userIds.length
      ? db
          .select({ id: schema.users.id, name: schema.users.name, displayName: schema.users.displayName })
          .from(schema.users)
          .where(inList(schema.users.id, userIds))
      : [],
    db
      .selectDistinct({ pageId: schema.pageDeliveries.pageId, userId: schema.pageDeliveries.userId })
      .from(schema.pageDeliveries)
      .where(
        and(
          inList(
            schema.pageDeliveries.pageId,
            rows.map((r) => r.id),
          ),
          inArray(schema.pageDeliveries.kind, ['page', 'escalation', 'update']),
          ne(schema.pageDeliveries.status, 'skipped'),
        ),
      ),
  ])
  const actor = (id: string | null) => {
    const u = id ? users.find((x) => x.id === id) : null
    return u ? { id: u.id, name: displayName(u) } : null
  }
  return rows.map((r) => {
    const ticket = r.subjectType === 'ticket' ? tickets.find((t) => t.id === Number(r.subjectId)) : null
    const monitor = r.subjectType === 'monitor' ? monitors.find((m) => m.id === Number(r.subjectId)) : null
    return {
      id: r.id,
      source: r.source,
      subject: {
        type: r.subjectType,
        id: r.subjectId,
        label: ticket
          ? `#${ticket.id} ${ticketTitle(ticket)}`
          : monitor
            ? monitor.name
            : r.subjectType === 'ticket'
              ? `Ticket #${r.subjectId}`
              : 'A deleted monitor',
        link: r.subjectType === 'ticket' ? `/tickets/${r.subjectId}` : '/monitoring',
      },
      severity: r.severity,
      state: r.state,
      step: r.step,
      reason: r.reason,
      decision: r.decision,
      people: people.filter((p) => p.pageId === r.id).length,
      openedBy: actor(r.openedById),
      acknowledgedBy: actor(r.acknowledgedById),
      acknowledgedAt: r.acknowledgedAt,
      acknowledgedVia: r.acknowledgedVia,
      resolvedBy: actor(r.resolvedById),
      resolvedAt: r.resolvedAt,
      resolvedVia: r.resolvedVia,
      nextEscalationAt: r.state === 'open' ? r.nextEscalationAt : null,
      createdAt: r.createdAt,
    } satisfies PageDTO
  })
}

/** The timeline: what happened, and every delivery (who, where, when, how it went). Team only. */
export async function pageTimeline(pageId: string) {
  const [entries, deliveries] = await Promise.all([
    db
      .select()
      .from(schema.pageLog)
      .where(eq(schema.pageLog.pageId, pageId))
      .orderBy(asc(schema.pageLog.at), asc(schema.pageLog.id)),
    db
      .select({
        d: schema.pageDeliveries,
        user: { id: schema.users.id, name: schema.users.name, displayName: schema.users.displayName },
      })
      .from(schema.pageDeliveries)
      .innerJoin(schema.users, eq(schema.users.id, schema.pageDeliveries.userId))
      .where(eq(schema.pageDeliveries.pageId, pageId))
      .orderBy(asc(schema.pageDeliveries.createdAt), asc(schema.pageDeliveries.id)),
  ])
  return {
    log: entries.map((e) => ({ id: e.id, type: e.type, actor: e.actorName, via: e.via, note: e.note, at: e.at })),
    deliveries: deliveries.map(({ d, user }) => ({
      id: d.id,
      person: displayName(user),
      channel: d.channel,
      kind: d.kind,
      reason: d.reason,
      status: d.status,
      attempts: d.attempts,
      error: d.error,
      at: d.sentAt ?? d.createdAt,
      nextAttemptAt: d.status === 'pending' || d.status === 'held' ? d.nextAttemptAt : null,
    })),
  }
}
export type PageTimelineDTO = Awaited<ReturnType<typeof pageTimeline>>

async function publishPage(event: H3Event, page: PageRow) {
  const [dto] = await toPageDTOs([page])
  publish(event, channels.members, { type: 'page.updated', body: dto! })
}

async function logPage(
  pageId: string,
  type: (typeof schema.pageLog.$inferInsert)['type'],
  entry: { actor?: PageActor | null; via?: string | null; note?: string | null } = {},
) {
  await db
    .insert(schema.pageLog)
    .values({
      pageId,
      type,
      actorId: entry.actor?.id ?? null,
      actorName: entry.actor?.name ?? null,
      via: entry.via ?? null,
      note: entry.note ?? null,
      at: new Date(),
    })
}

/** `page.*` events for webhooks and automations: no message text, no email addresses. */
async function pageEvent(
  event: H3Event,
  type: 'page.opened' | 'page.acknowledged' | 'page.escalated' | 'page.resolved',
  page: PageRow,
  extra: Record<string, unknown> = {},
) {
  await recordEvent(
    event,
    type,
    { type: 'page', id: page.id },
    {
      id: page.id,
      source: page.source,
      severity: page.severity,
      state: page.state,
      step: page.step,
      subject: { type: page.subjectType, id: page.subjectId },
      ...extra,
    },
  ).catch((error) => log.error('could not record a page event', error instanceof Error ? error.message : String(error)))
}

// --- opening ---------------------------------------------------------------------------------------------------------

export interface OpenPageInput {
  source: PageRow['source']
  subjectType: 'ticket' | 'monitor'
  subjectId: string
  severity: PageSeverity
  /** Why: who declared it, which policy. Shown on the timeline; never message text. */
  decision: Record<string, unknown>
  reason?: string | null
  openedBy?: PageActor | null
  /** Set: don't page anyone; the page waits for **Page the team**. The value says why. */
  held?: string | null
}

async function subjectForRouting(page: Pick<PageRow, 'subjectType' | 'subjectId'>): Promise<PageSubjectInput | null> {
  if (page.subjectType === 'ticket') {
    const t = await db.query.tickets.findFirst({
      where: eq(schema.tickets.id, Number(page.subjectId)),
      columns: { assigneeId: true },
    })
    return t ? { type: 'ticket', assigneeId: t.assigneeId } : null
  }
  const followers = await db
    .select({ userId: schema.monitorFollowers.userId })
    .from(schema.monitorFollowers)
    .where(eq(schema.monitorFollowers.monitorId, Number(page.subjectId)))
  return { type: 'monitor', followerIds: followers.map((f) => f.userId) }
}

/** Opens a page, or raises the open one for the same subject, or pages a held one. Never throws. */
export async function openPage(event: H3Event, input: OpenPageInput): Promise<PageRow | null> {
  try {
    return await open(event, input)
  } catch (error) {
    log.error('opening a page failed', {
      subject: `${input.subjectType}:${input.subjectId}`,
      error: error instanceof Error ? error.message : String(error),
    })
    return null
  }
}

async function open(event: H3Event, input: OpenPageInput, retried = false): Promise<PageRow | null> {
  const dedupeKey = `${input.subjectType}:${input.subjectId}`
  const now = new Date()
  const existing = await db.query.pages.findFirst({
    where: and(eq(schema.pages.dedupeKey, dedupeKey), ne(schema.pages.state, 'resolved')),
  })
  if (existing) {
    if (input.held) return existing
    if (existing.state === 'held') {
      const [opened] = await db
        .update(schema.pages)
        .set({
          state: 'open',
          severity: input.severity,
          source: input.source === 'manual' ? 'manual' : existing.source,
          reason: input.reason ?? existing.reason,
          openedById: input.openedBy?.id ?? existing.openedById,
          decision: { ...existing.decision, ...input.decision, wasHeld: existing.decision.held ?? true },
          createdAt: now,
          updatedAt: now,
        })
        .where(and(eq(schema.pages.id, existing.id), eq(schema.pages.state, 'held')))
        .returning()
      if (!opened) return existing
      await dispatchFirst(event, opened, input.source === 'manual')
      return opened
    }
    if (RANK[input.severity] > RANK[existing.severity]) return raise(event, existing, input)
    return existing
  }
  let page: PageRow
  try {
    ;[page] = (await db
      .insert(schema.pages)
      .values({
        id: `pg_${ulid().toLowerCase()}`,
        dedupeKey,
        source: input.source,
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        severity: input.severity,
        state: input.held ? 'held' : 'open',
        decision: { ...input.decision, ...(input.held ? { held: input.held } : {}) },
        reason: input.reason ?? null,
        openedById: input.openedBy?.id ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning()) as [PageRow]
  } catch (error) {
    // Someone opened one for the same subject at the same moment.
    if (!retried) return open(event, input, true)
    throw error
  }
  if (input.held) {
    await logPage(page.id, 'held', { note: input.held })
    await publishPage(event, page)
    log.info('page held', { page: page.id, subject: dedupeKey, why: input.held })
    return page
  }
  await dispatchFirst(event, page, input.source === 'manual')
  return page
}

/** Step 1: route, queue and send; schedule reminders and the escalation. */
async function dispatchFirst(event: H3Event, page: PageRow, manual: boolean) {
  const subject = await subjectForRouting(page)
  if (!subject) return
  const people = await pagingPeople()
  const all = routePageRecipients({ people, subject, severity: page.severity, manual, step: 1 })
  // Whoever pressed Page the team knows already, unless they're the only one it would reach.
  const routed = manual && page.openedById && all.length > 1 ? all.filter((r) => r.userId !== page.openedById) : all
  const prefs = new Map(people.map((p) => [p.id, p.prefs]))
  const rows = await planPageDeliveries(
    page,
    routed.map((r) => ({ ...r, prefs: prefs.get(r.userId)! })),
    'page',
  )
  await queueAndSend(event, rows)
  const { timing } = await readPagingSettings()
  const now = Date.now()
  // Nobody took it but the admins, who would be the escalation: there's nobody further to escalate to.
  const onlyAdmins = routed.length > 0 && routed.every((r) => r.reason === 'nobody_else')
  const [updated] = await db
    .update(schema.pages)
    .set({
      nextReminderAt: toDate(nextReminderAt(timing, page.severity, now)),
      nextEscalationAt: onlyAdmins ? null : toDate(nextEscalationAt(timing, 1, now)),
      step: onlyAdmins ? 2 : 1,
      updatedAt: new Date(now),
    })
    .where(eq(schema.pages.id, page.id))
    .returning()
  const reached = new Set(rows.filter((r) => r.status !== 'skipped').map((r) => r.userId)).size
  await logPage(page.id, 'opened', {
    actor: page.openedById ? await actorOf(page.openedById) : null,
    via: manual ? 'app' : 'system',
    note: `${routed.length} ${routed.length === 1 ? 'person' : 'people'} routed, ${reached} with a channel that takes it`,
  })
  if (manual) {
    const by = page.openedById ? await actorOf(page.openedById) : null
    const [dto] = await toPageDTOs([updated!])
    const others = routed.map((r) => r.userId).filter((id) => id !== page.openedById)
    await notify(
      event,
      others,
      {
        type: 'paging',
        message: `${by?.name ?? 'Someone'} paged the team (${pageSeverityMeta[page.severity].label}): ${dto!.subject.label}${page.reason ? `: ${page.reason}` : ''}`,
        link: dto!.subject.link,
      },
      { push: false },
    )
  }
  await pageEvent(event, 'page.opened', updated!, { people: routed.length })
  await publishPage(event, updated!)
  log.info('page opened', {
    page: page.id,
    subject: page.dedupeKey,
    severity: page.severity,
    routed: routed.length,
    deliveries: rows.length,
  })
}

const toDate = (ms: number | null) => (ms === null ? null : new Date(ms))

async function actorOf(id: string): Promise<PageActor | null> {
  const u = await db.query.users.findFirst({
    where: eq(schema.users.id, id),
    columns: { id: true, name: true, displayName: true },
  })
  return u ? { id: u.id, name: displayName(u) } : null
}

/** Urgent → Critical: "now Critical" to everyone paged, and the page to people who only take Critical. */
async function raise(event: H3Event, page: PageRow, input: OpenPageInput) {
  const [raised] = await db
    .update(schema.pages)
    .set({
      severity: input.severity,
      decision: { ...page.decision, raised: input.decision },
      reason: input.reason ?? page.reason,
      updatedAt: new Date(),
    })
    .where(eq(schema.pages.id, page.id))
    .returning()
  if (!raised) return page
  await logPage(page.id, 'raised', {
    actor: input.openedBy ?? null,
    note: `${pageSeverityMeta[page.severity].label} → ${pageSeverityMeta[input.severity].label}`,
  })
  if (raised.state === 'open' || raised.state === 'acknowledged') {
    const already = await pagedTargets(page.id)
    const people = await pagingPeople()
    const prefs = new Map(people.map((p) => [p.id, p.prefs]))
    const subject = await subjectForRouting(raised)
    const routed = subject
      ? routePageRecipients({ people, subject, severity: raised.severity, manual: input.source === 'manual', step: 1 })
      : []
    const pagedUsers = new Set(already.map((t) => t.userId))
    const rows: NewPageDelivery[] = [
      ...(await planPageDeliveries(
        raised,
        [...pagedUsers]
          .filter((id) => prefs.has(id))
          .map((userId) => ({ userId, reason: 'raised', prefs: prefs.get(userId)! })),
        'update',
        { only: already },
      )),
      ...(await planPageDeliveries(
        raised,
        routed.filter((r) => !pagedUsers.has(r.userId)).map((r) => ({ ...r, prefs: prefs.get(r.userId)! })),
        'page',
      )),
    ]
    await queueAndSend(event, rows)
    if (raised.state === 'open') {
      const { timing } = await readPagingSettings()
      await db
        .update(schema.pages)
        .set({
          nextReminderAt: toDate(nextReminderAt(timing, raised.severity, Date.now())),
          ...(raised.step < 2
            ? { nextEscalationAt: toDate(nextEscalationAt(timing, 1, raised.createdAt.getTime())) }
            : {}),
        })
        .where(eq(schema.pages.id, raised.id))
    }
  }
  await publishPage(event, raised)
  return raised
}

/** The channels a page reached (sent): reminders and follow-ups go to the same places. */
async function pagedTargets(pageId: string) {
  const rows = await db
    .selectDistinct({
      userId: schema.pageDeliveries.userId,
      channel: schema.pageDeliveries.channel,
      userChannelId: schema.pageDeliveries.userChannelId,
    })
    .from(schema.pageDeliveries)
    .where(
      and(
        eq(schema.pageDeliveries.pageId, pageId),
        inArray(schema.pageDeliveries.kind, ['page', 'reminder', 'escalation', 'update']),
        inArray(schema.pageDeliveries.status, ['sent', 'pending', 'held']),
      ),
    )
  return rows
}

/** Follow-ups ("Acknowledged by Sam (Telegram)", "Resolved") to everyone paged, except who did it. */
async function followUp(event: H3Event, page: PageRow, kind: 'acknowledged' | 'resolved', exceptUserId: string | null) {
  const targets = (await pagedTargets(page.id)).filter((t) => t.userId !== exceptUserId)
  if (!targets.length) return
  const people = await pagingPeople()
  const prefs = new Map(people.map((p) => [p.id, p.prefs]))
  const users = [...new Set(targets.map((t) => t.userId))].filter((id) => prefs.has(id))
  const rows = await planPageDeliveries(
    page,
    users.map((userId) => ({ userId, reason: kind, prefs: prefs.get(userId)! })),
    kind,
    { only: targets, everyChannel: true },
  )
  await queueAndSend(event, rows)
}

/** Deliveries still waiting (retries, quiet hours) aren't wanted once a page is acknowledged or resolved. */
async function dropWaiting(pageId: string, why: string) {
  await db
    .update(schema.pageDeliveries)
    .set({ status: 'skipped', nextAttemptAt: null, error: why })
    .where(
      and(
        eq(schema.pageDeliveries.pageId, pageId),
        inArray(schema.pageDeliveries.status, ['pending', 'held']),
        inArray(schema.pageDeliveries.kind, ['page', 'reminder', 'escalation', 'update']),
      ),
    )
}

// --- acting on a page ------------------------------------------------------------------------------------------------

export interface PageActionResult {
  ok: boolean
  message: string
  page: PageRow | null
}

export async function acknowledgePage(
  event: H3Event,
  pageId: string,
  actor: PageActor,
  via: string,
): Promise<PageActionResult> {
  const now = new Date()
  const [page] = await db
    .update(schema.pages)
    .set({
      state: 'acknowledged',
      acknowledgedById: actor.id,
      acknowledgedAt: now,
      acknowledgedVia: via,
      nextReminderAt: null,
      nextEscalationAt: null,
      updatedAt: now,
    })
    .where(and(eq(schema.pages.id, pageId), eq(schema.pages.state, 'open')))
    .returning()
  if (!page) return pageAlreadyDone(pageId)
  await dropWaiting(page.id, 'Acknowledged')
  await logPage(page.id, 'acknowledged', { actor, via })
  await followUp(event, page, 'acknowledged', actor.id)
  await pageEvent(event, 'page.acknowledged', page, { by: actor, via })
  await publishPage(event, page)
  return { ok: true, message: 'Acknowledged. Everyone paged was told you have it.', page }
}

export async function resolvePage(
  event: H3Event,
  pageId: string,
  actor: PageActor | null,
  via: string,
  options: { note?: string; logType?: 'resolved' | 'not_urgent' } = {},
): Promise<PageActionResult> {
  const before = await db.query.pages.findFirst({ where: eq(schema.pages.id, pageId) })
  if (!before) return { ok: false, message: 'This page no longer exists.', page: null }
  const now = new Date()
  const [page] = await db
    .update(schema.pages)
    .set({
      state: 'resolved',
      resolvedById: actor?.id ?? null,
      resolvedAt: now,
      resolvedVia: via,
      nextReminderAt: null,
      nextEscalationAt: null,
      updatedAt: now,
    })
    .where(and(eq(schema.pages.id, pageId), ne(schema.pages.state, 'resolved')))
    .returning()
  if (!page) return pageAlreadyDone(pageId)
  await dropWaiting(page.id, 'Resolved')
  await logPage(page.id, options.logType ?? 'resolved', { actor, via, note: options.note })
  if (before.state !== 'held') {
    await followUp(event, page, 'resolved', actor?.id ?? null)
    await pageEvent(event, 'page.resolved', page, {
      by: actor,
      via,
      ...(options.logType === 'not_urgent' ? { notUrgent: true } : {}),
    })
  }
  await publishPage(event, page)
  return {
    ok: true,
    message: options.logType === 'not_urgent' ? 'Marked not urgent, and the page resolved.' : 'Resolved.',
    page,
  }
}

export async function pageAlreadyDone(pageId: string): Promise<PageActionResult> {
  const page = (await db.query.pages.findFirst({ where: eq(schema.pages.id, pageId) })) ?? null
  if (!page) return { ok: false, message: 'This page no longer exists.', page }
  if (page.state === 'resolved') return { ok: false, message: 'This page is already resolved.', page }
  if (page.state === 'acknowledged') {
    const by = page.acknowledgedById ? await actorOf(page.acknowledgedById) : null
    return { ok: false, message: `Already acknowledged${by ? ` by ${by.name}` : ''}.`, page }
  }
  return { ok: false, message: 'This page wasn’t sent, so there’s nothing to acknowledge.', page }
}

/** **Not urgent**: lowers the ticket to Default urgency and resolves its page. */
export async function notUrgentPage(
  event: H3Event,
  pageId: string,
  actor: PageActor,
  via: string,
): Promise<PageActionResult> {
  const page = await db.query.pages.findFirst({ where: eq(schema.pages.id, pageId) })
  if (!page) return { ok: false, message: 'This page no longer exists.', page: null }
  if (page.subjectType !== 'ticket') return { ok: false, message: 'Only ticket pages can be marked not urgent.', page }
  if (page.state === 'resolved') return { ok: false, message: 'This page is already resolved.', page }
  const ticket = await db.query.tickets.findFirst({ where: eq(schema.tickets.id, Number(page.subjectId)) })
  if (ticket && ticket.urgency !== 'Default') {
    const [updated] = await db
      .update(schema.tickets)
      .set({ urgency: 'Default', updatedAt: new Date() })
      .where(eq(schema.tickets.id, ticket.id))
      .returning()
    setEventActor(event, { type: 'user', id: actor.id, name: actor.name })
    await broadcastTicket(event, updated!, 'ticket.updated')
  }
  return resolvePage(event, pageId, actor, via, {
    logType: 'not_urgent',
    note: ticket ? `Urgency lowered from ${ticket.urgency} to Default` : undefined,
  })
}

export async function actOnPage(event: H3Event, pageId: string, action: PageAction, actor: PageActor, via: string) {
  if (action === 'ack') return acknowledgePage(event, pageId, actor, via)
  if (action === 'resolve') return resolvePage(event, pageId, actor, via)
  return notUrgentPage(event, pageId, actor, via)
}

/** Resolves the open pages about a subject that's been dealt with (resolved ticket, monitor back up). */
export async function resolveSubjectPages(
  event: H3Event,
  subjectType: 'ticket' | 'monitor',
  subjectId: string | number,
  note: string,
  actor: PageActor | null = null,
) {
  try {
    const open = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(and(eq(schema.pages.dedupeKey, `${subjectType}:${subjectId}`), ne(schema.pages.state, 'resolved')))
    for (const p of open) await resolvePage(event, p.id, actor, actor ? 'app' : 'system', { note })
  } catch (error) {
    log.error('resolving pages failed', {
      subject: `${subjectType}:${subjectId}`,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

// --- the job ---------------------------------------------------------------------------------------------------------

async function escalate(event: H3Event, page: PageRow) {
  const people = await pagingPeople()
  const prefs = new Map(people.map((p) => [p.id, p.prefs]))
  const routed = routePageRecipients({
    people,
    subject: { type: 'ticket', assigneeId: null },
    severity: page.severity,
    step: 2,
  })
  const rows = await planPageDeliveries(
    page,
    routed.map((r) => ({ ...r, prefs: prefs.get(r.userId)! })),
    'escalation',
    { everyChannel: true, escalation: true },
  )
  await queueAndSend(event, rows)
  const minutes = Math.round((Date.now() - page.createdAt.getTime()) / 60_000)
  await logPage(page.id, 'escalated', {
    via: 'system',
    note: `Not acknowledged after ${minutes} min: sent to ${routed.length} ${routed.length === 1 ? 'admin' : 'admins'}`,
  })
  const [dto] = await toPageDTOs([page])
  await notify(
    event,
    routed.map((r) => r.userId),
    {
      type: 'paging',
      message: `Nobody acknowledged the ${pageSeverityMeta[page.severity].label} page in ${minutes} min: ${dto!.subject.label}`,
      link: dto!.subject.link,
    },
    { push: false },
  )
  await pageEvent(event, 'page.escalated', page, { admins: routed.length })
  await publishPage(event, page)
}

async function remind(event: H3Event, page: PageRow) {
  const targets = await pagedTargets(page.id)
  const people = await pagingPeople()
  const prefs = new Map(people.map((p) => [p.id, p.prefs]))
  const users = [...new Set(targets.map((t) => t.userId))].filter((id) => prefs.has(id))
  const planned = await planPageDeliveries(
    page,
    users.map((userId) => ({ userId, reason: 'reminder', prefs: prefs.get(userId)! })),
    'reminder',
    { only: targets, escalation: page.step >= 2 },
  )
  // A reminder in quiet hours is dropped, not held: the next one follows anyway.
  await queueAndSend(
    event,
    planned.map((r) =>
      r.status === 'held' ? { ...r, status: 'skipped' as const, nextAttemptAt: null, error: 'Quiet hours' } : r,
    ),
  )
  await logPage(page.id, 'reminded', { via: 'system', note: `Reminder ${page.reminders}` })
}

/**
 * The every-minute job: deliveries due again (retries, quiet hours over), escalations and reminders, and pages whose
 * subject was dealt with some other way (a ticket closed through the API, a monitor deleted).
 */
export async function processDuePages(event: H3Event) {
  const delivered = await retryDuePageDeliveries(event, DELIVERIES_PER_RUN)
  const now = new Date()
  const due = await db
    .select()
    .from(schema.pages)
    .where(
      and(
        eq(schema.pages.state, 'open'),
        or(lte(schema.pages.nextEscalationAt, now), lte(schema.pages.nextReminderAt, now)),
      ),
    )
    .orderBy(asc(schema.pages.severity), asc(schema.pages.createdAt))
    .limit(PAGES_PER_RUN)
  const { timing } = await readPagingSettings()
  let escalated = 0
  let reminded = 0
  for (const page of due) {
    const action = pageDueAction(
      {
        state: page.state,
        step: page.step,
        nextEscalationAt: page.nextEscalationAt?.getTime() ?? null,
        nextReminderAt: page.nextReminderAt?.getTime() ?? null,
      },
      now.getTime(),
    )
    if (!action) continue
    // Claimed by moving its times on: a second run at the same moment finds nothing to do.
    const next = toDate(nextReminderAt(timing, page.severity, now.getTime()))
    const [claimed] = await db
      .update(schema.pages)
      .set(
        action === 'escalate'
          ? { step: 2, nextEscalationAt: null, nextReminderAt: next, updatedAt: now }
          : { reminders: page.reminders + 1, nextReminderAt: next, updatedAt: now },
      )
      .where(
        and(
          eq(schema.pages.id, page.id),
          eq(schema.pages.state, 'open'),
          eq(schema.pages.step, page.step),
          eq(schema.pages.reminders, page.reminders),
        ),
      )
      .returning()
    if (!claimed) continue
    try {
      if (action === 'escalate') {
        await escalate(event, claimed)
        escalated++
      } else {
        await remind(event, claimed)
        reminded++
      }
    } catch (error) {
      log.error(`${action} failed`, { page: page.id, error: error instanceof Error ? error.message : String(error) })
    }
  }
  const settled = await settleFinishedSubjects(event)
  return { delivered, escalated, reminded, settled }
}

/** Pages about tickets that are resolved, closed, deleted or no longer urgent, and monitors that are up or gone. */
async function settleFinishedSubjects(event: H3Event) {
  const live = await db
    .select()
    .from(schema.pages)
    .where(ne(schema.pages.state, 'resolved'))
    .orderBy(asc(schema.pages.createdAt))
    .limit(100)
  if (!live.length) return 0
  const ticketIds = live.filter((p) => p.subjectType === 'ticket').map((p) => Number(p.subjectId))
  const monitorIds = live.filter((p) => p.subjectType === 'monitor').map((p) => Number(p.subjectId))
  const [tickets, monitors] = await Promise.all([
    ticketIds.length
      ? db
          .select({ id: schema.tickets.id, status: schema.tickets.status, urgency: schema.tickets.urgency })
          .from(schema.tickets)
          .where(inList(schema.tickets.id, ticketIds))
      : [],
    monitorIds.length
      ? db
          .select({ id: schema.monitors.id, state: schema.monitors.state, enabled: schema.monitors.enabled })
          .from(schema.monitors)
          .where(inList(schema.monitors.id, monitorIds))
      : [],
  ])
  let settled = 0
  for (const p of live) {
    let why: string | null = null
    if (p.subjectType === 'ticket') {
      const t = tickets.find((x) => x.id === Number(p.subjectId))
      // Manual pages stay until someone resolves them, unless the ticket is done.
      why = !t
        ? 'The ticket was deleted'
        : t.status === 'Resolved' || t.status === 'Closed'
          ? `The ticket was ${t.status.toLowerCase()}`
          : t.urgency === 'Default' && p.source !== 'manual'
            ? 'The ticket is no longer urgent'
            : null
    } else {
      const m = monitors.find((x) => x.id === Number(p.subjectId))
      why = !m
        ? 'The monitor was deleted'
        : !m.enabled
          ? 'The monitor was paused'
          : m.state === 'up' && p.source !== 'manual'
            ? 'The monitor is back up'
            : null
    }
    if (why) {
      await resolvePage(event, p.id, null, 'system', { note: why })
      settled++
    }
  }
  return settled
}

/** Housekeeping (hourly): pages, their deliveries and timelines are kept 90 days after they resolve. */
export async function prunePages() {
  const cutoff = new Date(Date.now() - 90 * 86_400_000)
  await db
    .delete(schema.pages)
    .where(
      and(eq(schema.pages.state, 'resolved'), isNotNull(schema.pages.resolvedAt), lte(schema.pages.resolvedAt, cutoff)),
    )
  await db.delete(schema.pageLinkUses).where(lte(schema.pageLinkUses.usedAt, new Date(Date.now() - 2 * 86_400_000)))
}

// --- sources ---------------------------------------------------------------------------------------------------------

/**
 * An urgent ticket's page, once phase 1 decided whether it may page (`outcome`): paged opens (or raises) the page;
 * a guest's or a capped customer's is held for **Page the team**.
 */
export async function pageTicketPeople(
  event: H3Event,
  ticket: typeof schema.tickets.$inferSelect,
  input: { outcome: PageOutcome; source: PageSource; raisedFrom: TicketUrgency | null },
) {
  if (ticket.urgency === 'Default') return
  const held =
    input.outcome === 'guest'
      ? 'A guest chose this urgency, and guest paging is off'
      : input.outcome === 'capped'
        ? 'Past the paging limits for customers'
        : null
  await openPage(event, {
    source: 'ticket',
    subjectType: 'ticket',
    subjectId: String(ticket.id),
    severity: severityForUrgency(ticket.urgency),
    decision: {
      declaredBy: input.source,
      urgency: ticket.urgency,
      outcome: input.outcome,
      ...(input.raisedFrom ? { raisedFrom: input.raisedFrom } : {}),
      aiCheck: 'off',
    },
    held,
  })
}

/** A ticket's urgency or status changed: a resolved, closed or no-longer-urgent ticket resolves its page. */
export async function ticketPageFollows(
  event: H3Event,
  ticket: typeof schema.tickets.$inferSelect,
  actor: PageActor | null,
) {
  if (ticket.status === 'Resolved' || ticket.status === 'Closed')
    return resolveSubjectPages(event, 'ticket', ticket.id, `The ticket was ${ticket.status.toLowerCase()}`, actor)
  if (ticket.urgency === 'Default') {
    const open = await db.query.pages.findFirst({
      where: and(
        eq(schema.pages.dedupeKey, `ticket:${ticket.id}`),
        ne(schema.pages.state, 'resolved'),
        ne(schema.pages.source, 'manual'),
      ),
    })
    if (open)
      await resolvePage(event, open.id, actor, actor ? 'app' : 'system', { note: 'The ticket is no longer urgent' })
    return
  }
  // Lowered from Emergency to Urgent: the open page follows, quietly.
  if (ticket.urgency === 'Urgent') {
    await db
      .update(schema.pages)
      .set({ severity: 'urgent', updatedAt: new Date() })
      .where(
        and(
          eq(schema.pages.dedupeKey, `ticket:${ticket.id}`),
          ne(schema.pages.state, 'resolved'),
          eq(schema.pages.severity, 'critical'),
          eq(schema.pages.source, 'ticket'),
        ),
      )
  }
}

/** A monitor went down: its page, at the monitor's severity. */
export async function pageMonitorDown(
  event: H3Event,
  monitor: { id: number; severity: PageSeverity },
  outageId: number | null,
) {
  await openPage(event, {
    source: 'monitor',
    subjectType: 'monitor',
    subjectId: String(monitor.id),
    severity: monitor.severity,
    decision: { declaredBy: 'monitor', outageId },
  })
}

/**
 * **Page the team**: opens a page about a ticket or monitor at the chosen severity, pages a held one, or raises the
 * open one. A page that's already open at that severity or higher is refused, so two people don't page twice.
 */
export async function pageTheTeam(
  event: H3Event,
  actor: PageActor,
  input: { subjectType: 'ticket' | 'monitor'; subjectId: number; severity: PageSeverity; reason: string | null },
) {
  const exists =
    input.subjectType === 'ticket'
      ? await db.query.tickets.findFirst({ where: eq(schema.tickets.id, input.subjectId), columns: { id: true } })
      : await db.query.monitors.findFirst({ where: eq(schema.monitors.id, input.subjectId), columns: { id: true } })
  if (!exists)
    throw createError({
      status: 404,
      message: input.subjectType === 'ticket' ? 'Ticket not found' : 'Monitor not found',
    })
  const live = await db.query.pages.findFirst({
    where: and(
      eq(schema.pages.dedupeKey, `${input.subjectType}:${input.subjectId}`),
      ne(schema.pages.state, 'resolved'),
    ),
  })
  if (live && live.state !== 'held' && RANK[live.severity] >= RANK[input.severity]) {
    const by = live.acknowledgedById ? await actorOf(live.acknowledgedById) : null
    throw createError({
      status: 409,
      message:
        live.state === 'acknowledged'
          ? `${by?.name ?? 'Someone'} already acknowledged the page. Resolve it to page again.`
          : 'The team is being paged about this already.',
    })
  }
  const { allowed } = await hitRateLimit(`page-the-team:${actor.id}`, 10, 60 * 60_000)
  if (!allowed) throw createError({ status: 429, message: 'You paged the team 10 times this hour. Try again later.' })
  const page = await open(event, {
    source: 'manual',
    subjectType: input.subjectType,
    subjectId: String(input.subjectId),
    severity: input.severity,
    reason: input.reason,
    openedBy: actor,
    decision: { declaredBy: 'team', manual: true },
  })
  if (!page) throw createError({ status: 500, message: 'Couldn’t page the team' })
  return (await db.query.pages.findFirst({ where: eq(schema.pages.id, page.id) }))!
}
