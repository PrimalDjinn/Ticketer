import type { H3Event } from 'h3'
import { and, asc, count, eq, gt, inArray, lte } from 'drizzle-orm'
import { ulid } from 'ulid'
import { db, schema } from 'hub:db'
import type { PushContent } from '@tenzi/push'

/**
 * Page deliveries (`page_deliveries`): one row per page, person and channel. Planned with the person's channels,
 * quiet hours and limits (shared/utils/pages.ts), sent at once in the background, and retried by the every-minute job
 * 1, 2, 5, 10 and 20 minutes later. A channel that's gone for good (a blocked Telegram bot) is marked disconnected
 * and its owner told. Messages are built when sent, at the recipient's content level, from the page's current state.
 */
const log = useLogger('pages')
const LEASE_MS = 2 * 60_000
const NTFY_TIMEOUT_MS = 10_000

export type PageRow = typeof schema.pages.$inferSelect
export type PageDeliveryRow = typeof schema.pageDeliveries.$inferSelect
type Kind = PageDeliveryRow['kind']

export interface NewPageDelivery {
  pageId: string
  userId: string
  channel: PageChannelKind
  userChannelId: number | null
  kind: Kind
  reason: string
  status?: 'pending' | 'held' | 'skipped'
  nextAttemptAt?: Date | null
  error?: string | null
}

export async function insertPageDeliveries(rows: NewPageDelivery[]): Promise<PageDeliveryRow[]> {
  if (!rows.length) return []
  const now = Date.now()
  const values = rows.map((r, i) => {
    const status = r.status ?? 'pending'
    return {
      id: ulid(now + i),
      pageId: r.pageId,
      userId: r.userId,
      channel: r.channel,
      userChannelId: r.userChannelId,
      kind: r.kind,
      reason: r.reason,
      status,
      // Pending rows are leased to whoever sends them now; held ones wait for quiet hours to end.
      nextAttemptAt: status === 'pending' ? new Date(now + LEASE_MS) : (r.nextAttemptAt ?? null),
      error: r.error ?? null,
      createdAt: new Date(now),
    }
  })
  return inChunks(values, rowsPerInsert(schema.pageDeliveries), (part) =>
    db.insert(schema.pageDeliveries).values(part).returning(),
  )
}

/**
 * The deliveries for `people`: each of their channels that takes the page, held for quiet hours, or capped at
 * `PERSON_PAGE_LIMIT` messages in `PERSON_WINDOW_MS` per channel (then one summary, then nothing until the window
 * passes). Follow-ups (acknowledged, resolved) aren't held for quiet hours: they're skipped then.
 */
export async function planPageDeliveries(
  page: Pick<PageRow, 'id' | 'severity'>,
  recipients: { userId: string; reason: string; prefs: PagingPrefs }[],
  kind: Kind,
  options: {
    everyChannel?: boolean
    escalation?: boolean
    only?: { channel: PageChannelKind; userChannelId: number | null }[]
  } = {},
): Promise<NewPageDelivery[]> {
  if (!recipients.length) return []
  const ids = recipients.map((r) => r.userId)
  const now = Date.now()
  const [channelRows, browsers, phones, recent] = await Promise.all([
    db.select().from(schema.userChannels).where(inList(schema.userChannels.userId, ids)),
    db
      .selectDistinct({ userId: schema.pushSubscriptions.userId })
      .from(schema.pushSubscriptions)
      .where(inList(schema.pushSubscriptions.userId, ids)),
    db
      .selectDistinct({ userId: schema.pushDevices.userId })
      .from(schema.pushDevices)
      .where(inList(schema.pushDevices.userId, ids)),
    db
      .select({
        userId: schema.pageDeliveries.userId,
        channel: schema.pageDeliveries.channel,
        userChannelId: schema.pageDeliveries.userChannelId,
        kind: schema.pageDeliveries.kind,
        n: count(),
      })
      .from(schema.pageDeliveries)
      .where(
        and(
          inList(schema.pageDeliveries.userId, ids),
          inArray(schema.pageDeliveries.status, ['pending', 'sent', 'failed']),
          gt(schema.pageDeliveries.createdAt, new Date(now - PERSON_WINDOW_MS)),
        ),
      )
      .groupBy(
        schema.pageDeliveries.userId,
        schema.pageDeliveries.channel,
        schema.pageDeliveries.userChannelId,
        schema.pageDeliveries.kind,
      ),
  ])
  const withBrowser = new Set(browsers.map((b) => b.userId))
  const withPhone = new Set(phones.map((p) => p.userId))
  const followUp = kind === 'acknowledged' || kind === 'resolved'
  const out: NewPageDelivery[] = []
  for (const r of recipients) {
    let targets = channelsForPage({
      prefs: r.prefs,
      channels: channelRows.filter((c) => c.userId === r.userId),
      hasBrowser: withBrowser.has(r.userId),
      hasPhone: withPhone.has(r.userId),
      severity: page.severity,
      everyChannel: options.everyChannel,
    })
    if (options.only)
      targets = targets.filter((t) =>
        options.only!.some((o) => o.channel === t.channel && o.userChannelId === t.userChannelId),
      )
    const quiet = quietDecision(r.prefs, page.severity, now, { escalation: options.escalation })
    for (const t of targets) {
      const base = {
        pageId: page.id,
        userId: r.userId,
        channel: t.channel,
        userChannelId: t.userChannelId,
        kind,
        reason: r.reason,
      }
      if (!quiet.send) {
        out.push(
          followUp
            ? { ...base, status: 'skipped', error: 'Quiet hours' }
            : { ...base, status: 'held', nextAttemptAt: new Date(quiet.until), error: 'Held for quiet hours' },
        )
        continue
      }
      const mine = recent.filter(
        (x) => x.userId === r.userId && x.channel === t.channel && x.userChannelId === t.userChannelId,
      )
      const sentHere = out.filter(
        (x) =>
          x.userId === r.userId &&
          x.channel === t.channel &&
          x.userChannelId === t.userChannelId &&
          x.status !== 'skipped' &&
          x.status !== 'held',
      ).length
      const decision = personCapDecision({
        recent: mine.reduce((n, x) => n + Number(x.n), 0) + sentHere,
        summarySent:
          mine.some((x) => x.kind === 'summary') ||
          out.some((x) => x.userId === r.userId && x.channel === t.channel && x.kind === 'summary'),
      })
      if (decision === 'send') out.push(base)
      else {
        if (decision === 'summary') out.push({ ...base, kind: 'summary' })
        out.push({
          ...base,
          status: 'skipped',
          error: `Over ${PERSON_PAGE_LIMIT} messages in ${PERSON_WINDOW_MS / 60_000} minutes`,
        })
      }
    }
  }
  return out
}

// --- building messages -----------------------------------------------------------------------------------------------

interface SendContext {
  pages: Map<string, PageRow | null>
  views: Map<string, PageView | null>
  people: Map<string, Awaited<ReturnType<typeof pageResponder>>>
  prefs: Map<string, PagingPrefs>
  appName: string | null
  personalStandard: boolean | null
}

function newContext(): SendContext {
  return {
    pages: new Map(),
    views: new Map(),
    people: new Map(),
    prefs: new Map(),
    appName: null,
    personalStandard: null,
  }
}

async function pageOf(ctx: SendContext, id: string) {
  if (!ctx.pages.has(id))
    ctx.pages.set(id, (await db.query.pages.findFirst({ where: eq(schema.pages.id, id) })) ?? null)
  return ctx.pages.get(id)!
}

/** The page as a recipient at `level` may see it. Never email addresses, internal notes, attachments or tasks. */
export async function buildPageView(
  event: H3Event,
  page: PageRow,
  level: PagingContentLevel,
): Promise<PageView | null> {
  const standard = level === 'standard'
  if (page.subjectType === 'ticket') {
    const ticket = await db.query.tickets.findFirst({ where: eq(schema.tickets.id, Number(page.subjectId)) })
    if (!ticket) return null
    const creator =
      standard && ticket.creatorId
        ? await db.query.users.findFirst({
            where: eq(schema.users.id, ticket.creatorId),
            columns: { id: true, name: true, displayName: true, isGuest: true },
          })
        : null
    const flat = ticket.info.replace(/\s+/g, ' ').trim()
    return {
      id: page.id,
      severity: page.severity,
      source: page.source,
      subject: { type: 'ticket', ref: ticket.reference.slice(-8), urgency: ticket.urgency },
      title: standard ? ticket.title?.trim() || flat.slice(0, 80) || null : null,
      reporter: standard && creator ? displayName(creator) : null,
      excerpt:
        standard && flat
          ? flat.length > PAGE_EXCERPT_CHARS
            ? `${flat.slice(0, PAGE_EXCERPT_CHARS - 1)}…`
            : flat
          : null,
      reason: standard ? page.reason : null,
      link: publicUrl(event, ticketLink(ticket)),
    }
  }
  const monitor = await db.query.monitors.findFirst({ where: eq(schema.monitors.id, Number(page.subjectId)) })
  if (!monitor) return null
  return {
    id: page.id,
    severity: page.severity,
    source: page.source,
    subject: { type: 'monitor', name: monitor.name, error: monitor.state === 'down' ? monitor.lastError : null },
    title: null,
    reporter: null,
    excerpt: null,
    reason: standard ? page.reason : null,
    link: publicUrl(event, '/monitoring'),
  }
}

async function viewFor(event: H3Event, ctx: SendContext, page: PageRow, userId: string) {
  if (ctx.personalStandard === null) ctx.personalStandard = (await readPagingSettings()).personal.personalStandard
  let prefs = ctx.prefs.get(userId)
  if (!prefs) {
    const person = ctx.people.get(userId)
    prefs = (await readPrefs(userId, (person?.role ?? 'member') as 'admin' | 'member' | 'viewer')).prefs
    ctx.prefs.set(userId, prefs)
  }
  const level: PagingContentLevel = prefs.contentLevel === 'standard' && ctx.personalStandard ? 'standard' : 'minimal'
  const key = `${page.id}:${level}`
  if (!ctx.views.has(key)) ctx.views.set(key, await buildPageView(event, page, level))
  return ctx.views.get(key)!
}

async function messageFor(page: PageRow, view: PageView, kind: Kind) {
  if (kind === 'acknowledged' || kind === 'resolved') {
    const id = kind === 'acknowledged' ? page.acknowledgedById : page.resolvedById
    const user = id
      ? await db.query.users.findFirst({
          where: eq(schema.users.id, id),
          columns: { id: true, name: true, displayName: true },
        })
      : null
    const via = kind === 'acknowledged' ? page.acknowledgedVia : page.resolvedVia
    return pageMessage(view, kind, { by: user ? displayName(user) : null, via: via ? (VIA_LABEL[via] ?? via) : null })
  }
  if (kind === 'escalation')
    return pageMessage(view, 'escalation', {
      minutes:
        Math.round(((page.nextEscalationAt?.getTime() ?? Date.now()) - page.createdAt.getTime()) / 60_000) || undefined,
    })
  return pageMessage(view, kind)
}

export const VIA_LABEL: Record<string, string> = {
  app: 'in Tenzi',
  telegram: 'Telegram',
  link: 'a link',
  system: 'Tenzi',
}

// --- sending ---------------------------------------------------------------------------------------------------------

class GoneError extends Error {}

/** ntfy's JSON publishing: POST to the server's root with the topic in the body, so titles and buttons may be any text. */
export async function postNtfy(
  config: NtfyConfig,
  message: {
    title: string
    message: string
    priority: number
    tags?: string[]
    click?: string
    actions?: Record<string, unknown>[]
  },
) {
  const url = new URL(config.url)
  const topic = url.pathname.split('/').filter(Boolean).pop()!
  const root = `${url.origin}${url.pathname.slice(0, url.pathname.lastIndexOf('/')) || ''}/`
  const problem = await webhookUrlProblem(root)
  if (problem) throw new Error(problem)
  const response = await fetch(root, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(NTFY_TIMEOUT_MS),
    headers: {
      'content-type': 'application/json',
      ...(config.token ? { authorization: `Bearer ${config.token}` } : {}),
    },
    body: JSON.stringify({ topic, ...message }),
  })
  if (response.ok) return
  // Never the answer verbatim: it can echo the topic or a token.
  const text = httpErrorText(response.status, response.statusText, (await response.text().catch(() => '')).slice(0, 500))
  if (response.status === 401 || response.status === 403 || response.status === 404) throw new GoneError(text)
  throw new Error(text)
}

async function sendOne(event: H3Event, ctx: SendContext, d: PageDeliveryRow, page: PageRow): Promise<string | null> {
  const person = ctx.people.get(d.userId) ?? (await pageResponder(d.userId))
  ctx.people.set(d.userId, person)
  if (!person) throw new GoneError('This person can no longer be paged')
  const view = await viewFor(event, ctx, page, d.userId)
  if (!view) throw new GoneError('What the page is about was deleted')
  const m = d.kind === 'summary' ? pageMessage(view, 'summary') : await messageFor(page, view, d.kind)
  const link = d.kind === 'summary' ? publicUrl(event, '/paging') : view.link
  const text = pageMessageText(m, link)
  // Buttons only while there's something to do, and for people who may do it.
  const actions = m.actionable && person.canAct && (page.state === 'open' || page.state === 'acknowledged')
  const canAck = actions && page.state === 'open'
  ctx.appName ??= brandName(await readBranding(), event)

  switch (d.channel) {
    case 'telegram': {
      const channel = d.userChannelId
        ? await db.query.userChannels.findFirst({ where: eq(schema.userChannels.id, d.userChannelId) })
        : null
      if (!channel?.externalChatId || channel.state !== 'connected' || !channel.enabled)
        throw new GoneError('The Telegram link was removed or turned off')
      const buttons: TelegramButton[][] = []
      if (actions) {
        const row: TelegramButton[] = []
        if (canAck) row.push({ text: 'Acknowledge', data: pageButtonData('ack', page.id) })
        row.push({ text: 'Resolve', data: pageButtonData('resolve', page.id) })
        if (page.subjectType === 'ticket' && view.subject.type === 'ticket' && view.subject.urgency !== 'Default')
          row.push({ text: 'Not urgent', data: pageButtonData('not-urgent', page.id) })
        buttons.push(row)
      }
      // The ticket or monitor first; then, for a page, its timeline in Paging (docs/use/paging.md).
      const links: TelegramButton[] = []
      if (telegramLinkButtonOk(link)) links.push({ text: `Open ${ctx.appName}`, url: link })
      const timeline = d.kind === 'summary' ? null : publicUrl(event, `/paging?page=${encodeURIComponent(page.id)}`)
      if (timeline && telegramLinkButtonOk(timeline)) links.push({ text: 'Timeline', url: timeline })
      if (links.length) buttons.push(links)
      try {
        return await sendTelegramMessage(channel.externalChatId, text, buttons)
      } catch (error) {
        if (error instanceof TelegramError && error.gone) {
          await markTelegramGone(event, channel.externalUserId!, error.message)
          throw new GoneError(error.message)
        }
        throw error
      }
    }
    case 'ntfy': {
      const channel = d.userChannelId
        ? await db.query.userChannels.findFirst({ where: eq(schema.userChannels.id, d.userChannelId) })
        : null
      if (!channel || channel.state !== 'connected' || !channel.enabled)
        throw new GoneError('The ntfy topic was removed or turned off')
      const config = await readNtfyConfig(channel)
      if (!config) throw new GoneError('The topic’s settings can’t be read')
      const buttons: Record<string, unknown>[] = []
      if (canAck)
        buttons.push({
          action: 'http',
          label: 'Acknowledge',
          url: await pageActionUrl(event, page.id, d.id, 'ack'),
          method: 'POST',
          clear: true,
        })
      if (actions)
        buttons.push({
          action: 'http',
          label: 'Resolve',
          url: await pageActionUrl(event, page.id, d.id, 'resolve'),
          method: 'POST',
          clear: true,
        })
      buttons.push({ action: 'view', label: 'Open', url: link })
      try {
        await postNtfy(config, {
          title: `${ctx.appName}: ${m.title}`,
          message: [m.headline, ...m.details].join('\n'),
          // 5 (urgent) bypasses Do Not Disturb on Android; follow-ups are quiet.
          priority: !m.actionable ? 3 : page.severity === 'critical' ? 5 : 4,
          tags: [page.severity === 'critical' ? 'rotating_light' : 'warning'],
          click: link,
          actions: buttons,
        })
      } catch (error) {
        if (error instanceof GoneError)
          await db
            .update(schema.userChannels)
            .set({ state: 'disconnected', lastError: error.message })
            .where(eq(schema.userChannels.id, channel.id))
        throw error
      }
      return null
    }
    case 'webpush': {
      const subs = await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, d.userId))
      if (!subs.length) throw new GoneError('No browser has push turned on')
      const path = appPathOf(link, basePath())
      const message = {
        title: `${ctx.appName}: ${m.title}`,
        body: [m.headline, ...m.details].join('\n').slice(0, 400),
        link: path,
        tag: path,
        page: {
          id: page.id,
          critical: page.severity === 'critical' && m.actionable,
          ...(canAck ? { ack: await pageActionUrl(event, page.id, d.id, 'ack') } : {}),
          ...(actions ? { resolve: await pageActionUrl(event, page.id, d.id, 'resolve') } : {}),
        },
      }
      const gone: number[] = []
      let sent = 0
      for (const sub of subs) {
        const result = await sendPush(sub, message, {
          subject: siteOrigin(event),
          urgency: m.actionable ? 'high' : 'normal',
          ttl: 3600,
        })
        if (result === 'gone') gone.push(sub.id)
        if (result === 'sent') sent++
      }
      if (gone.length) await db.delete(schema.pushSubscriptions).where(inList(schema.pushSubscriptions.id, gone))
      if (!sent) throw new Error('No browser took the push')
      return null
    }
    case 'app': {
      const devices = await devicesOf(d.userId)
      if (!devices.length) throw new GoneError('No phone is registered')
      const path = appPathOf(link, basePath())
      const content: PushContent = {
        title: `${ctx.appName}: ${m.title}`,
        body: m.headline.slice(0, 240),
        link: path,
        server: publicRoot(event),
        tag: path,
      }
      const result = await sendToDevices(
        event,
        devices.map((device) => ({ device, content })),
      )
      if (!result.sent)
        throw new Error(
          result.removed === devices.length ? 'The phones are no longer registered' : 'No phone took the push',
        )
      return null
    }
  }
}

export interface PageDeliveryResult {
  delivery: PageDeliveryRow
  ok: boolean
  gaveUp: boolean
  error: string | null
}

/** One try: records the outcome on the delivery and its channel. Never throws. */
async function attempt(event: H3Event, ctx: SendContext, d: PageDeliveryRow): Promise<PageDeliveryResult> {
  const now = Date.now()
  const attempts = d.attempts + 1
  const page = await pageOf(ctx, d.pageId)
  try {
    if (!page) throw new GoneError('The page was deleted')
    const key = await sendOne(event, ctx, d, page)
    await db
      .update(schema.pageDeliveries)
      .set({
        status: 'sent',
        attempts,
        nextAttemptAt: null,
        error: null,
        sentAt: new Date(now),
        providerMessageKey: key,
      })
      .where(eq(schema.pageDeliveries.id, d.id))
    if (d.userChannelId)
      await db
        .update(schema.userChannels)
        .set({ lastSentAt: new Date(now), lastError: null })
        .where(eq(schema.userChannels.id, d.userChannelId))
    return { delivery: d, ok: true, gaveUp: false, error: null }
  } catch (error) {
    const message = deliveryErrorText(error)
    const retryAfter = error instanceof TelegramError && error.retryAfter ? now + error.retryAfter * 1000 : null
    const next = error instanceof GoneError ? null : (retryAfter ?? pageRetryAt(now, attempts))
    log.warn('page delivery failed', {
      page: d.pageId,
      channel: d.channel,
      kind: d.kind,
      attempt: attempts,
      error: message,
    })
    await db
      .update(schema.pageDeliveries)
      .set({
        status: next ? 'pending' : 'failed',
        attempts,
        nextAttemptAt: next ? new Date(next) : null,
        error: message,
      })
      .where(eq(schema.pageDeliveries.id, d.id))
    if (d.userChannelId && !(error instanceof GoneError))
      await db
        .update(schema.userChannels)
        .set({ lastError: message })
        .where(eq(schema.userChannels.id, d.userChannelId))
    return { delivery: d, ok: false, gaveUp: !next, error: message }
  }
}

/** Sends pending deliveries now, in parallel. */
export async function sendPageDeliveries(event: H3Event, rows: PageDeliveryRow[]) {
  const ctx = newContext()
  const results = await Promise.all(rows.filter((r) => r.status === 'pending').map((d) => attempt(event, ctx, d)))
  await noticeGivenUp(event, results)
  return results
}

/** Queues and sends in the background; failures go to the job's retries. */
export async function queueAndSend(event: H3Event, rows: NewPageDelivery[]) {
  const inserted = await insertPageDeliveries(rows)
  if (inserted.some((r) => r.status === 'pending')) {
    event.waitUntil(
      sendPageDeliveries(event, inserted).catch((error) =>
        log.error('sending pages failed', error instanceof Error ? error.message : String(error)),
      ),
    )
  }
  return inserted
}

/** A page that couldn't reach a person on a channel, after every try: they and the admins hear in the app, once an hour. */
async function noticeGivenUp(event: H3Event, results: PageDeliveryResult[]) {
  for (const r of results.filter((x) => x.gaveUp && (x.delivery.kind === 'page' || x.delivery.kind === 'escalation'))) {
    const { allowed } = await hitRateLimit(
      `page-notice:${r.delivery.userId}:${r.delivery.channel}:${r.delivery.userChannelId ?? ''}`,
      1,
      60 * 60_000,
    )
    if (!allowed) continue
    const channel = PAGE_CHANNEL_LABEL[r.delivery.channel]
    const person = await pageResponder(r.delivery.userId)
    await notify(
      event,
      r.delivery.userId,
      { type: 'paging', message: `A page couldn’t reach you on ${channel}: ${r.error}`, link: '/account#paging' },
      { push: false },
    )
    const admins = (await adminIds()).filter((id) => id !== r.delivery.userId)
    if (admins.length && person)
      await notify(
        event,
        admins,
        {
          type: 'paging',
          message: `A page couldn’t reach ${person.name} on ${channel}: ${r.error}`,
          link: `/paging?page=${r.delivery.pageId}`,
        },
        { push: false },
      )
  }
}

export const PAGE_CHANNEL_LABEL: Record<PageChannelKind, string> = {
  telegram: 'Telegram',
  ntfy: 'ntfy',
  webpush: 'browser push',
  app: 'the phone app',
}

/** The every-minute job: held deliveries whose quiet hours ended, and retries that are due. */
export async function retryDuePageDeliveries(event: H3Event, limit: number) {
  const now = new Date()
  const due = await db
    .select()
    .from(schema.pageDeliveries)
    .where(
      and(inArray(schema.pageDeliveries.status, ['pending', 'held']), lte(schema.pageDeliveries.nextAttemptAt, now)),
    )
    .orderBy(asc(schema.pageDeliveries.nextAttemptAt))
    .limit(limit)
  const ctx = newContext()
  const results: PageDeliveryResult[] = []
  for (const d of due) {
    const [claimed] = await db
      .update(schema.pageDeliveries)
      .set({ status: 'pending', nextAttemptAt: new Date(now.getTime() + LEASE_MS) })
      .where(
        and(
          eq(schema.pageDeliveries.id, d.id),
          eq(schema.pageDeliveries.status, d.status),
          lte(schema.pageDeliveries.nextAttemptAt, now),
        ),
      )
      .returning()
    if (!claimed) continue
    const page = await pageOf(ctx, d.pageId)
    const stale = !page ? 'The page was deleted' : staleReason(page, d)
    if (stale) {
      await db
        .update(schema.pageDeliveries)
        .set({ status: 'skipped', nextAttemptAt: null, error: stale })
        .where(eq(schema.pageDeliveries.id, d.id))
      continue
    }
    results.push(await attempt(event, ctx, claimed))
  }
  await noticeGivenUp(event, results)
  return results.length
}

/** Why a delivery isn't wanted any more: its page moved on. */
function staleReason(page: PageRow, d: PageDeliveryRow) {
  if (d.kind === 'acknowledged' || d.kind === 'resolved' || d.kind === 'summary') return null
  if (page.state === 'resolved') return 'The page was resolved'
  if (page.state === 'acknowledged') return 'The page was acknowledged'
  return null
}

/** Account > Paging > Test: a sample page to one channel, without buttons, never queued or escalated. Throws its error. */
export async function sendPagingTest(
  event: H3Event,
  userId: string,
  target: { channel: typeof schema.userChannels.$inferSelect } | { push: 'webpush' | 'app' },
) {
  const appName = brandName(await readBranding(), event)
  const link = publicUrl(event, '/account#paging')
  const headline = `✅ Test page from ${appName}. Pages for you arrive like this.`
  try {
    if ('push' in target) {
      if (target.push === 'webpush') {
        const subs = await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId))
        if (!subs.length) throw new Error('Turn on push notifications on this device first')
        const results = await Promise.all(
          subs.map((sub) =>
            sendPush(
              sub,
              {
                title: `${appName}: test page`,
                body: headline,
                link: '/account#paging',
                tag: 'paging-test',
                page: { id: 'test', critical: false },
              },
              { subject: siteOrigin(event), urgency: 'high', ttl: 600 },
            ),
          ),
        )
        if (!results.includes('sent')) throw new Error('No browser took the push')
      } else {
        const devices = await devicesOf(userId)
        if (!devices.length) throw new Error('Sign in to the app on your phone first')
        const result = await sendToDevices(
          event,
          devices.map((device) => ({
            device,
            content: {
              title: `${appName}: test page`,
              body: headline,
              link: '/account#paging',
              server: publicRoot(event),
              tag: 'paging-test',
            },
          })),
        )
        if (!result.sent) throw new Error('No phone took the push')
      }
      return
    }
    const c = target.channel
    if (c.provider === 'telegram') {
      if (!c.externalChatId) throw new Error('The Telegram link is incomplete')
      await sendTelegramMessage(c.externalChatId, `${headline}\n${link}`)
    } else {
      const config = await readNtfyConfig(c)
      if (!config) throw new Error('The topic’s settings can’t be read')
      await postNtfy(config, {
        title: `${appName}: test page`,
        message: headline,
        priority: 4,
        tags: ['white_check_mark'],
        click: link,
      })
    }
    await db
      .update(schema.userChannels)
      .set({ lastSentAt: new Date(), lastError: null })
      .where(eq(schema.userChannels.id, c.id))
  } catch (error) {
    const message = deliveryErrorText(error)
    if ('channel' in target) {
      await db
        .update(schema.userChannels)
        .set({ lastError: message })
        .where(eq(schema.userChannels.id, target.channel.id))
      if (error instanceof TelegramError && error.gone)
        await markTelegramGone(event, target.channel.externalUserId!, message)
    }
    throw createError({ status: 502, message: `The test failed: ${message}` })
  }
}
