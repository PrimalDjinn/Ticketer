// Pages and personal paging (rfcs/0004-urgent-paging.md, phase 2): who a page goes to, through which of their
// channels, when quiet hours hold it, the limits, reminders, escalation, and what each message says. Shared by the
// server and the Account and Monitoring pages. Pure: no auto-imports and no database, so tests/pages.test.ts can load it
// directly.

export const PAGE_SEVERITIES = ['urgent', 'critical'] as const
export type PageSeverity = (typeof PAGE_SEVERITIES)[number]

export const PAGE_STATES = ['held', 'open', 'acknowledged', 'resolved'] as const
export type PageState = (typeof PAGE_STATES)[number]

export const pageSeverityMeta: Record<PageSeverity, { label: string; icon: string }> = {
  urgent: { label: 'Urgent', icon: '⚠️' },
  critical: { label: 'Critical', icon: '🚨' },
}

export const pageStateMeta: Record<PageState, { label: string; color: 'warning' | 'error' | 'success' | 'neutral' }> = {
  held: { label: 'Not paged', color: 'neutral' },
  open: { label: 'Not acknowledged', color: 'error' },
  acknowledged: { label: 'Acknowledged', color: 'warning' },
  resolved: { label: 'Resolved', color: 'success' },
}

/** A ticket's urgency as a page's severity: Urgent pages as Urgent, Emergency as Critical. */
export function severityForUrgency(urgency: 'Urgent' | 'Emergency'): PageSeverity {
  return urgency === 'Emergency' ? 'critical' : 'urgent'
}

// --- preferences -----------------------------------------------------------------------------------------------------

export const PAGING_TICKET_LEVELS = ['off', 'emergency', 'urgent'] as const
export const PAGING_TICKET_SCOPES = ['mine', 'mine_or_unassigned', 'all'] as const
export const PAGING_MONITOR_LEVELS = ['off', 'following', 'all'] as const
/** For a channel (and browser or phone push): `critical` takes Critical pages only, `urgent` both. */
export const PAGING_CHANNEL_LEVELS = ['critical', 'urgent'] as const
export const PAGING_PUSH_LEVELS = ['off', 'critical', 'urgent'] as const
export const PAGING_CONTENT_LEVELS = ['minimal', 'standard'] as const

export type PagingTicketLevel = (typeof PAGING_TICKET_LEVELS)[number]
export type PagingTicketScope = (typeof PAGING_TICKET_SCOPES)[number]
export type PagingMonitorLevel = (typeof PAGING_MONITOR_LEVELS)[number]
export type PagingChannelLevel = (typeof PAGING_CHANNEL_LEVELS)[number]
export type PagingPushLevel = (typeof PAGING_PUSH_LEVELS)[number]
export type PagingContentLevel = (typeof PAGING_CONTENT_LEVELS)[number]

export const pagingTicketLevelMeta: Record<PagingTicketLevel, { label: string }> = {
  off: { label: 'Off' },
  emergency: { label: 'Emergency only' },
  urgent: { label: 'Urgent and Emergency' },
}
export const pagingTicketScopeMeta: Record<PagingTicketScope, { label: string }> = {
  mine: { label: 'Assigned to me' },
  mine_or_unassigned: { label: 'Assigned to me or unassigned' },
  all: { label: 'All' },
}
export const pagingMonitorLevelMeta: Record<PagingMonitorLevel, { label: string }> = {
  off: { label: 'Off' },
  following: { label: 'Ones I follow' },
  all: { label: 'All' },
}
export const pagingChannelLevelMeta: Record<PagingChannelLevel, { label: string }> = {
  critical: { label: 'Critical only' },
  urgent: { label: 'Urgent and Critical' },
}
export const pagingPushLevelMeta: Record<PagingPushLevel, { label: string }> = {
  off: { label: 'Off' },
  critical: { label: 'Critical only' },
  urgent: { label: 'Urgent and Critical' },
}

export interface PagingPrefs {
  tickets: PagingTicketLevel
  ticketScope: PagingTicketScope
  monitors: PagingMonitorLevel
  /** `HH:MM`; both null: no quiet hours. */
  quietStart: string | null
  quietEnd: string | null
  /** IANA time zone for the quiet hours; null: UTC. */
  timeZone: string | null
  quietCritical: boolean
  onCall: boolean
  contentLevel: PagingContentLevel
  browserPush: PagingPushLevel
  appPush: PagingPushLevel
}

type TeamRole = 'admin' | 'member' | 'viewer'

/**
 * Defaults by role, used until someone saves their own: admins hear about Urgent and Emergency tickets and every
 * monitor; members about Emergency tickets that are theirs or nobody's, and the monitors they follow; viewers about
 * the monitors they follow. Nobody has quiet hours; Critical always goes through. Personal channels get Minimal content.
 */
export function defaultPagingPrefs(role: TeamRole): PagingPrefs {
  return {
    tickets: role === 'admin' ? 'urgent' : role === 'member' ? 'emergency' : 'off',
    ticketScope: role === 'admin' ? 'all' : 'mine_or_unassigned',
    monitors: role === 'admin' ? 'all' : 'following',
    quietStart: null,
    quietEnd: null,
    timeZone: null,
    quietCritical: true,
    onCall: false,
    contentLevel: 'minimal',
    browserPush: 'urgent',
    appPush: 'urgent',
  }
}

/** Whether a ticket preference takes a page of this severity. */
export function ticketLevelTakes(level: PagingTicketLevel, severity: PageSeverity) {
  return level === 'urgent' || (level === 'emergency' && severity === 'critical')
}

/** Whether a channel (or push) level takes a page of this severity. */
export function channelLevelTakes(level: PagingChannelLevel | PagingPushLevel, severity: PageSeverity) {
  return level === 'urgent' || (level === 'critical' && severity === 'critical')
}

// --- quiet hours -----------------------------------------------------------------------------------------------------

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

export function isQuietTime(value: string) {
  return TIME.test(value)
}

function minutesOf(value: string) {
  const m = TIME.exec(value)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** Minutes since midnight at `now` in `timeZone` (UTC when it's missing or unknown). */
export function localMinutes(now: number, timeZone: string | null) {
  let zone = timeZone || 'UTC'
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone })
  } catch {
    zone = 'UTC'
  }
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(now))
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0)
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0)
  return (hour % 24) * 60 + minute
}

/**
 * When the person's quiet hours end, if `now` is inside them; null when it isn't (or they have none). A window may
 * cross midnight (22:00 to 07:00). Precise to the minute; a daylight-saving change inside the window can move the end
 * by an hour.
 */
export function quietUntil(
  prefs: Pick<PagingPrefs, 'quietStart' | 'quietEnd' | 'timeZone'>,
  now: number,
): number | null {
  if (!prefs.quietStart || !prefs.quietEnd) return null
  const start = minutesOf(prefs.quietStart)
  const end = minutesOf(prefs.quietEnd)
  if (start === null || end === null || start === end) return null
  const m = localMinutes(now, prefs.timeZone)
  const inside = start < end ? m >= start && m < end : m >= start || m < end
  if (!inside) return null
  const minutesLeft = (end - m + 1440) % 1440 || 1440
  const startOfMinute = now - (now % 60_000)
  return startOfMinute + minutesLeft * 60_000
}

/**
 * Whether a delivery goes now or waits for quiet hours to end. Critical pages go through when the person kept **Still
 * send Critical** on; escalations of Critical pages always do.
 */
export function quietDecision(
  prefs: Pick<PagingPrefs, 'quietStart' | 'quietEnd' | 'timeZone' | 'quietCritical'>,
  severity: PageSeverity,
  now: number,
  options: { escalation?: boolean } = {},
): { send: true } | { send: false; until: number } {
  const until = quietUntil(prefs, now)
  if (until === null) return { send: true }
  if (severity === 'critical' && (prefs.quietCritical || options.escalation)) return { send: true }
  return { send: false, until }
}

// --- routing ---------------------------------------------------------------------------------------------------------

export interface PagingPerson {
  id: string
  role: TeamRole
  prefs: PagingPrefs
}

export type PageSubjectInput =
  { type: 'ticket'; assigneeId: string | null } | { type: 'monitor'; followerIds: readonly string[] }

export type RouteReason =
  'assignee' | 'on_call' | 'preferences' | 'follows' | 'all_monitors' | 'page_the_team' | 'escalation' | 'nobody_else'

export interface RoutedPerson {
  userId: string
  reason: RouteReason
}

/**
 * Who a page goes to, at its step:
 *  - Step 1, a ticket: people on call, and its assignee if their preferences take this severity. With neither, everyone
 *    whose preferences take it (and whose **Which tickets** includes it).
 *  - Step 1, a monitor: people on call, followers (unless their monitors preference is off), and people who chose all.
 *  - **Page the team**: people on call, and everyone whose preferences take the subject, whatever **Which tickets** says.
 *  - Step 2 (escalation): every admin.
 * Step 1 with nobody at all goes to every admin, so a page never reaches no one.
 */
export function routePageRecipients(input: {
  people: readonly PagingPerson[]
  subject: PageSubjectInput
  severity: PageSeverity
  manual?: boolean
  step: 1 | 2
}): RoutedPerson[] {
  const { people, subject, severity } = input
  const out = new Map<string, RouteReason>()
  const add = (id: string, reason: RouteReason) => {
    if (!out.has(id)) out.set(id, reason)
  }
  if (input.step === 2) {
    for (const p of people) if (p.role === 'admin') add(p.id, 'escalation')
    return [...out].map(([userId, reason]) => ({ userId, reason }))
  }
  for (const p of people) if (p.prefs.onCall) add(p.id, 'on_call')
  if (subject.type === 'ticket') {
    const takes = (p: PagingPerson) => ticketLevelTakes(p.prefs.tickets, severity)
    if (input.manual) {
      for (const p of people) if (takes(p)) add(p.id, 'page_the_team')
    } else {
      const assignee = subject.assigneeId ? people.find((p) => p.id === subject.assigneeId) : undefined
      if (assignee && takes(assignee)) add(assignee.id, 'assignee')
      if (!out.size) {
        for (const p of people) {
          if (!takes(p)) continue
          const scope = p.prefs.ticketScope
          const mine = subject.assigneeId === p.id
          if (scope === 'all' || mine || (scope === 'mine_or_unassigned' && !subject.assigneeId))
            add(p.id, 'preferences')
        }
      }
    }
  } else {
    const followers = new Set(subject.followerIds)
    for (const p of people) {
      if (p.prefs.monitors === 'off') continue
      if (input.manual) add(p.id, 'page_the_team')
      else if (followers.has(p.id)) add(p.id, 'follows')
      else if (p.prefs.monitors === 'all') add(p.id, 'all_monitors')
    }
  }
  if (!out.size) for (const p of people) if (p.role === 'admin') add(p.id, 'nobody_else')
  return [...out].map(([userId, reason]) => ({ userId, reason }))
}

export const routeReasonMeta: Record<RouteReason, { label: string }> = {
  assignee: { label: 'Assigned to it' },
  on_call: { label: 'On call' },
  preferences: { label: 'Their paging preferences' },
  follows: { label: 'Follows this monitor' },
  all_monitors: { label: 'Paged for all monitors' },
  page_the_team: { label: 'Page the team' },
  escalation: { label: 'Escalated to admins' },
  nobody_else: { label: 'Admin: nobody else takes it' },
}

export type PageChannelKind = 'telegram' | 'ntfy' | 'webpush' | 'app'

export interface PersonChannel {
  id: number
  provider: 'telegram' | 'ntfy'
  severities: PagingChannelLevel
  enabled: boolean
  state: 'pending' | 'connected' | 'disconnected'
}

/**
 * The channels a page reaches for one person: their connected personal channels that take this severity, their
 * browsers and phones when their push preferences do. An escalation uses every channel, whatever its severity.
 */
export function channelsForPage(input: {
  prefs: Pick<PagingPrefs, 'browserPush' | 'appPush'>
  channels: readonly PersonChannel[]
  hasBrowser: boolean
  hasPhone: boolean
  severity: PageSeverity
  everyChannel?: boolean
}): { channel: PageChannelKind; userChannelId: number | null }[] {
  const takes = (level: PagingChannelLevel | PagingPushLevel) =>
    level !== 'off' && (input.everyChannel || channelLevelTakes(level, input.severity))
  const out: { channel: PageChannelKind; userChannelId: number | null }[] = []
  for (const c of input.channels)
    if (c.enabled && c.state === 'connected' && takes(c.severities))
      out.push({ channel: c.provider, userChannelId: c.id })
  if (input.hasBrowser && takes(input.prefs.browserPush)) out.push({ channel: 'webpush', userChannelId: null })
  if (input.hasPhone && takes(input.prefs.appPush)) out.push({ channel: 'app', userChannelId: null })
  return out
}

// --- limits, retries, reminders, escalation --------------------------------------------------------------------------

/** Per person and channel: at most this many messages in `PERSON_WINDOW_MS`, then one summary, then quiet. */
export const PERSON_PAGE_LIMIT = 10
export const PERSON_WINDOW_MS = 10 * 60_000

/** For one more message to a person's channel, given how many it had in the window and whether it got the summary. */
export function personCapDecision(input: {
  recent: number
  summarySent: boolean
  limit?: number
}): 'send' | 'summary' | 'skip' {
  const limit = input.limit ?? PERSON_PAGE_LIMIT
  if (input.recent < limit) return 'send'
  return input.summarySent ? 'skip' : 'summary'
}

/** Tries at a page delivery, the first included: retries 1, 2, 5, 10 and 20 minutes after the one before. */
export const PAGE_DELIVERY_ATTEMPTS = 6
const RETRY_MINUTES = [1, 2, 5, 10, 20]

/** When to try again after `attempts` tries; null when they're used up. A little early: the job runs once a minute. */
export function pageRetryAt(from: number, attempts: number): number | null {
  const minutes = RETRY_MINUTES[attempts - 1]
  return minutes === undefined ? null : from + minutes * 60_000 - 5000
}

export interface PageTiming {
  /** Repeat an unacknowledged page every so many minutes; 0 turns reminders off. */
  remindCriticalMinutes: number
  remindUrgentMinutes: number
  /** Escalate to every admin after so many unacknowledged minutes. */
  escalation: boolean
  escalateMinutes: number
}

export const DEFAULT_PAGE_TIMING: PageTiming = {
  remindCriticalMinutes: 5,
  remindUrgentMinutes: 15,
  escalation: true,
  escalateMinutes: 10,
}

/** The next reminder after `from`, or null when reminders are off for this severity. */
export function nextReminderAt(timing: PageTiming, severity: PageSeverity, from: number): number | null {
  const minutes = severity === 'critical' ? timing.remindCriticalMinutes : timing.remindUrgentMinutes
  return minutes > 0 ? from + minutes * 60_000 : null
}

/** When an unacknowledged page at step 1 moves to step 2, or null when escalation is off or it's done. */
export function nextEscalationAt(timing: PageTiming, step: number, openedAt: number): number | null {
  return timing.escalation && step < 2 ? openedAt + timing.escalateMinutes * 60_000 : null
}

/** What the every-minute job does with an open page now: escalate it, remind its people, or nothing. */
export function pageDueAction(
  page: { state: PageState; step: number; nextEscalationAt: number | null; nextReminderAt: number | null },
  now: number,
): 'escalate' | 'remind' | null {
  if (page.state !== 'open') return null
  if (page.step < 2 && page.nextEscalationAt !== null && page.nextEscalationAt <= now) return 'escalate'
  if (page.nextReminderAt !== null && page.nextReminderAt <= now) return 'remind'
  return null
}

// --- messages --------------------------------------------------------------------------------------------------------

/** One page, already reduced to the recipient's content level: Minimal leaves `title`, `reporter`, `excerpt`, `reason` null. */
export interface PageView {
  id: string
  severity: PageSeverity
  source: 'ticket' | 'monitor' | 'manual'
  subject:
    | { type: 'ticket'; ref: string; urgency: 'Default' | 'Urgent' | 'Emergency' }
    | { type: 'monitor'; name: string; error: string | null }
  title: string | null
  reporter: string | null
  excerpt: string | null
  reason: string | null
  link: string
}

export type PageMessageKind = 'page' | 'reminder' | 'escalation' | 'update' | 'acknowledged' | 'resolved' | 'summary'

export interface PageMessage {
  /** For providers with a title (ntfy, push). */
  title: string
  /** The first line. */
  headline: string
  /** More lines, without the link. */
  details: string[]
  /** Acknowledge and the other buttons belong on it. */
  actionable: boolean
}

function about(v: PageView) {
  if (v.subject.type === 'monitor') return `${v.subject.name} is down${v.subject.error ? `: ${v.subject.error}` : ''}`
  if (v.source === 'manual') return `Page the team about ticket ${v.subject.ref}`
  return v.subject.urgency === 'Default' ? `Ticket ${v.subject.ref}` : `${v.subject.urgency} ticket ${v.subject.ref}`
}

/** What a message says, for every provider. Never email addresses, internal notes, attachments or linked tasks. */
export function pageMessage(
  v: PageView,
  kind: PageMessageKind,
  extra: { by?: string | null; via?: string | null; minutes?: number } = {},
): PageMessage {
  const sev = pageSeverityMeta[v.severity]
  const subject = about(v)
  const details = [
    v.title,
    v.reporter ? `From ${v.reporter}` : null,
    v.excerpt,
    v.reason ? `Reason: ${v.reason}` : null,
  ].filter((x): x is string => !!x)
  const by = extra.by ? ` by ${extra.by}${extra.via ? ` (${extra.via})` : ''}` : ''
  switch (kind) {
    case 'page':
      return { title: `${sev.label} page`, headline: `${sev.icon} ${sev.label}: ${subject}`, details, actionable: true }
    case 'reminder':
      return {
        title: `${sev.label} page: still open`,
        headline: `⏰ Not acknowledged yet: ${subject}`,
        details,
        actionable: true,
      }
    case 'escalation':
      return {
        title: `${sev.label} page: escalated`,
        headline: `⏫ Escalated to admins${extra.minutes ? ` after ${extra.minutes} min` : ''} without an acknowledgement: ${subject}`,
        details,
        actionable: true,
      }
    case 'update':
      return {
        title: `Now ${sev.label}`,
        headline: `${sev.icon} Now ${sev.label}: ${subject}`,
        details,
        actionable: true,
      }
    case 'acknowledged':
      return {
        title: 'Page acknowledged',
        headline: `✅ Acknowledged${by}: ${subject}`,
        details: [],
        actionable: false,
      }
    case 'resolved':
      return { title: 'Page resolved', headline: `☑️ Resolved${by}: ${subject}`, details: [], actionable: false }
    case 'summary':
      return {
        title: 'More pages',
        headline: `📟 More pages are waiting: you've had ${PERSON_PAGE_LIMIT} in ${PERSON_WINDOW_MS / 60_000} minutes here, so the rest wait in Ticketer for a while.`,
        details: [],
        actionable: false,
      }
  }
}

/** Plain text: the headline, the details and the link. */
export function pageMessageText(m: PageMessage, link: string) {
  return [m.headline, ...m.details, link].join('\n')
}
