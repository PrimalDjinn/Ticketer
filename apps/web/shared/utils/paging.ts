// Paging decisions for alert channels (rfcs/0004-urgent-paging.md, phase 1), shared by the server and the Monitoring
// page. Pure: no auto-imports and no database, so tests/paging.test.ts can load it directly.

/** Which tickets also go to an alert channel. */
export const CHANNEL_TICKET_RULES = ['off', 'emergency', 'urgent'] as const
export type ChannelTicketRule = (typeof CHANNEL_TICKET_RULES)[number]

/** How much of a ticket leaves Ticketer through a channel. */
export const CHANNEL_CONTENT_LEVELS = ['minimal', 'standard'] as const
export type ChannelContentLevel = (typeof CHANNEL_CONTENT_LEVELS)[number]

export const channelTicketRuleMeta: Record<ChannelTicketRule, { label: string }> = {
  off: { label: 'Off' },
  emergency: { label: 'Emergency tickets' },
  urgent: { label: 'Urgent and Emergency tickets' },
}

export const channelContentLevelMeta: Record<ChannelContentLevel, { label: string; description: string }> = {
  minimal: { label: 'Minimal', description: 'Urgency, the ticket reference and a link. No title, names or text.' },
  standard: {
    label: 'Standard',
    description: 'Also the title, the reporter’s display name and the first 300 characters of the description.',
  },
}

/** Characters of the description a Standard page carries. */
export const PAGE_EXCERPT_CHARS = 300

/** Per channel: at most this many ticket pages in `CHANNEL_WINDOW_MS`; the next one becomes a summary. */
export const CHANNEL_PAGE_LIMIT = 20
export const CHANNEL_WINDOW_MS = 10 * 60_000

/** Tries at an alert, the first included; retries wait 1, 2, 4, then 8 minutes. */
export const ALERT_ATTEMPTS = 5

/** When to try again after `attempts` tries: a little early, since the job runs once a minute. */
export function alertRetryAt(from: number, attempts: number) {
  return from + 60_000 * 2 ** (attempts - 1) - 5000
}

type Urgency = 'Default' | 'Urgent' | 'Emergency'
const RANK: Record<Urgency, number> = { Default: 0, Urgent: 1, Emergency: 2 }

/** Whether a ticket at `urgency` (new, or raised from `previous`) is a page at all: lowering never is. */
export function isPageableChange(urgency: Urgency, previous: Urgency | null): urgency is 'Urgent' | 'Emergency' {
  if (urgency === 'Default') return false
  return previous === null || RANK[urgency] > RANK[previous]
}

/** Whether a channel with this rule takes a ticket page at this urgency. */
export function channelTakesTicket(rule: ChannelTicketRule, urgency: 'Urgent' | 'Emergency') {
  return rule === 'urgent' || (rule === 'emergency' && urgency === 'Emergency')
}

/** Who declared the urgency: the team (always pages), a customer with an account, or a guest. */
export type PageSource = 'team' | 'customer' | 'guest'

export interface PagingCaps {
  /** Guests' urgent tickets page only when this is on. */
  guestTickets: boolean
  /** Pages per customer (or per guest network address) in an hour, and in a day. */
  customerPerHour: number
  customerPerDay: number
  /** Pages from all customers and guests together, in an hour. */
  customersPerHour: number
}

export const DEFAULT_PAGING_CAPS: PagingCaps = {
  guestTickets: false,
  customerPerHour: 1,
  customerPerDay: 5,
  customersPerHour: 10,
}

/** What happened to a ticket page: sent to channels, or why not. */
export type PageOutcome = 'paged' | 'guest' | 'capped'

/**
 * Whether urgency declared by `source` may page, given how many pages that requester and all customers already made.
 * The team always pages; customers and guests are capped, and guests need `guestTickets` on.
 */
export function customerPageOutcome(
  source: PageSource,
  caps: PagingCaps,
  counts: { requesterHour: number; requesterDay: number; customersHour: number },
): PageOutcome {
  if (source === 'team') return 'paged'
  if (source === 'guest' && !caps.guestTickets) return 'guest'
  if (
    counts.requesterHour >= caps.customerPerHour ||
    counts.requesterDay >= caps.customerPerDay ||
    counts.customersHour >= caps.customersPerHour
  )
    return 'capped'
  return 'paged'
}

/**
 * Per channel, for one more ticket page: `send` it, or this one would pass the limit, so `pause` the channel with one
 * summary, or the channel is paused already, so `hold` it for the summary sent when the pause ends.
 */
export function channelPageDecision(input: {
  recentPages: number
  pausedAt: number | null
  now: number
  limit?: number
  windowMs?: number
}): 'send' | 'pause' | 'hold' {
  const limit = input.limit ?? CHANNEL_PAGE_LIMIT
  const windowMs = input.windowMs ?? CHANNEL_WINDOW_MS
  if (input.pausedAt !== null && input.now - input.pausedAt < windowMs) return 'hold'
  return input.recentPages >= limit ? 'pause' : 'send'
}

// --- messages --------------------------------------------------------------------------------------------------------

export interface MonitorAlert {
  kind: 'down' | 'up' | 'reminder' | 'test'
  monitor: { id: number; name: string; url: string }
  error: string | null
  status: number | null
  since: string
  /** Minutes down so far (reminder) or in total (up). */
  downFor: number
  link: string
}

/** An urgent ticket, already reduced to the channel's content level: Minimal leaves title, reporter and excerpt null. */
export interface TicketAlert {
  kind: 'ticket'
  urgency: 'Urgent' | 'Emergency'
  /** Raised from a lower urgency, rather than opened at it. */
  raised: boolean
  ticket: { id: number; ref: string; title: string | null; reporter: string | null; excerpt: string | null }
  link: string
  test?: boolean
}

/** Instead of more pages: the channel hit its limit (`pause`), what arrived while paused (`release`), or customer caps. */
export interface SummaryAlert {
  kind: 'summary'
  reason: 'pause' | 'release' | 'capped'
  count: number
  /** When paging resumes (pause), ISO. */
  until: string | null
  link: string
}

export type Alert = MonitorAlert | TicketAlert | SummaryAlert

/** Removes what the content level doesn't allow. Never emails, internal notes, tasks or attachments, at any level. */
export function ticketAlertFor(
  level: ChannelContentLevel,
  ticket: { id: number; reference: string; title: string | null; info: string; reporter: string | null },
  urgency: 'Urgent' | 'Emergency',
  raised: boolean,
  link: string,
): TicketAlert {
  const ref = ticket.reference.slice(-8)
  if (level === 'minimal')
    return {
      kind: 'ticket',
      urgency,
      raised,
      ticket: { id: ticket.id, ref, title: null, reporter: null, excerpt: null },
      link,
    }
  const flat = ticket.info.replace(/\s+/g, ' ').trim()
  const title = ticket.title?.trim() || flat.slice(0, 80) || null
  const excerpt = flat.length > PAGE_EXCERPT_CHARS ? `${flat.slice(0, PAGE_EXCERPT_CHARS - 1)}…` : flat
  return {
    kind: 'ticket',
    urgency,
    raised,
    ticket: { id: ticket.id, ref, title, reporter: ticket.reporter, excerpt: excerpt || null },
    link,
  }
}

/** One alert as text, for every channel type. */
export interface AlertMessage {
  /** One line: the chat message's first line, an email's subject. */
  text: string
  /** More lines: error, excerpt, the link. */
  details: string
  /** For services with a title field (ntfy, Apprise). */
  title: string
  /** Problem (red), warning (orange), good news or a test (green), information. */
  tone: 'problem' | 'warning' | 'ok' | 'info'
  /** The signed webhook's `type`. */
  webhookType: string
  /** For a WhatsApp template's first parameter: what it's about. */
  subject: string
  /** Values for {{placeholders}} in custom HTTP requests. */
  values: Record<(typeof ALERT_PLACEHOLDERS)[number], string>
}

export const ALERT_PLACEHOLDERS = [
  'monitor',
  'status',
  'kind',
  'error',
  'url',
  'since',
  'downFor',
  'message',
  'link',
  'ticket',
  'urgency',
  'title',
  'reporter',
  'excerpt',
] as const

function monitorText(a: MonitorAlert) {
  switch (a.kind) {
    case 'down':
      return `🔴 ${a.monitor.name} is down${a.error ? `: ${a.error}` : ''}`
    case 'reminder':
      return `🔴 ${a.monitor.name} is still down after ${a.downFor} min${a.error ? `: ${a.error}` : ''}`
    case 'up':
      return `🟢 ${a.monitor.name} is back up after ${a.downFor} min`
    case 'test':
      return `✅ Test alert from Ticketer for ${a.monitor.name}`
  }
}

const EMPTY = {
  monitor: '',
  status: '',
  kind: '',
  error: '',
  url: '',
  since: '',
  downFor: '',
  message: '',
  link: '',
  ticket: '',
  urgency: '',
  title: '',
  reporter: '',
  excerpt: '',
}

export function alertMessage(a: Alert): AlertMessage {
  if (a.kind === 'ticket') {
    const icon = a.urgency === 'Emergency' ? '🚨' : '⚠️'
    const test = a.test ? 'Test: ' : ''
    const what = a.raised ? `Ticket ${a.ticket.ref} raised to ${a.urgency}` : `${a.urgency} ticket ${a.ticket.ref}`
    const text = `${icon} ${test}${what}${a.ticket.title ? `: ${a.ticket.title}` : ''}`
    const details = [a.ticket.reporter ? `From ${a.ticket.reporter}` : '', a.ticket.excerpt ?? '', a.link]
      .filter(Boolean)
      .join('\n')
    return {
      text,
      details,
      title: `Ticketer: ${a.urgency} ticket`,
      tone: a.urgency === 'Emergency' ? 'problem' : 'warning',
      webhookType: 'ticket.urgent',
      subject: `Ticket ${a.ticket.ref}`,
      values: {
        ...EMPTY,
        kind: a.test ? 'test' : 'ticket',
        status: a.urgency.toLowerCase(),
        message: text,
        link: a.link,
        ticket: a.ticket.ref,
        urgency: a.urgency,
        title: a.ticket.title ?? '',
        reporter: a.ticket.reporter ?? '',
        excerpt: a.ticket.excerpt ?? '',
      },
    }
  }
  if (a.kind === 'summary') {
    const n = a.count === 1 ? '1 more urgent ticket' : `${a.count} more urgent tickets`
    const until = a.until ? new Date(a.until).toISOString().slice(11, 16) : null
    const text =
      a.reason === 'pause'
        ? `🚨 ${n}: too many pages for this channel, so it's paused${until ? ` until ${until} UTC` : ''}. Open Ticketer to see them all.`
        : a.reason === 'release'
          ? `🚨 ${n} came in while paging this channel was paused. Open Ticketer to see them.`
          : `🚨 Urgent tickets from customers are waiting: they're past the paging limits, so they aren't paged one by one. Open Ticketer to see them.`
    return {
      text,
      details: a.link,
      title: 'Ticketer: urgent tickets',
      tone: 'problem',
      webhookType: 'alert.summary',
      subject: 'Urgent tickets',
      values: { ...EMPTY, kind: 'summary', message: text, link: a.link },
    }
  }
  const text = monitorText(a)
  return {
    text,
    details: [a.error && a.kind !== 'up' ? `Error: ${a.error}` : '', a.link].filter(Boolean).join('\n'),
    title: `Ticketer: ${a.monitor.name}`,
    tone: a.kind === 'up' || a.kind === 'test' ? 'ok' : 'problem',
    webhookType: `monitor.${a.kind}`,
    subject: a.monitor.name,
    values: {
      ...EMPTY,
      monitor: a.monitor.name,
      status: a.kind === 'up' || a.kind === 'test' ? 'up' : 'down',
      kind: a.kind,
      error: a.error ?? '',
      url: a.monitor.url,
      since: a.since,
      downFor: String(a.downFor),
      message: text,
      link: a.link,
    },
  }
}

/**
 * Fills {{placeholders}}. Inside JSON, values are escaped (without the surrounding quotes) so the template stays valid;
 * in addresses, they're URL-encoded. Unknown placeholders stay as they are.
 */
export function fillAlertTemplate(template: string, values: Record<string, string>, mode: 'text' | 'json' | 'url') {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, key: string) => {
    if (!(key in values)) return all
    const v = values[key]!
    return mode === 'json' ? JSON.stringify(v).slice(1, -1) : mode === 'url' ? encodeURIComponent(v) : v
  })
}
