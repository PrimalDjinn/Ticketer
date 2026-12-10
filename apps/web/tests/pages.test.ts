import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createClient } from '@libsql/client'
import { test } from 'vitest'
import {
  channelsForPage,
  DEFAULT_PAGE_TIMING,
  defaultPagingPrefs,
  nextEscalationAt,
  nextReminderAt,
  pageDueAction,
  pageMessage,
  pageRetryAt,
  personCapDecision,
  quietDecision,
  quietUntil,
  routePageRecipients,
  type PagingPerson,
  type PageView,
} from '../shared/utils/pages.ts'
import {
  hashLinkCode,
  newConfirmCode,
  newLinkCode,
  pageButtonData,
  readPageButtonData,
  signPageLink,
  telegramRequestOk,
  telegramStartCode,
  verifyPageLink,
} from '../server/utils/pages/codes.ts'

const admin = (id: string, prefs = {}): PagingPerson => ({
  id,
  role: 'admin',
  prefs: { ...defaultPagingPrefs('admin'), ...prefs },
})
const member = (id: string, prefs = {}): PagingPerson => ({
  id,
  role: 'member',
  prefs: { ...defaultPagingPrefs('member'), ...prefs },
})
const viewer = (id: string, prefs = {}): PagingPerson => ({
  id,
  role: 'viewer',
  prefs: { ...defaultPagingPrefs('viewer'), ...prefs },
})
const ids = (routed: { userId: string }[]) => routed.map((r) => r.userId).sort()

// --- routing ---------------------------------------------------------------------------------------------------------

test('defaults: admins take Urgent and Emergency tickets, members Emergency only, viewers none', () => {
  const people = [admin('a'), member('m'), viewer('v')]
  const urgent = routePageRecipients({
    people,
    subject: { type: 'ticket', assigneeId: null },
    severity: 'urgent',
    step: 1,
  })
  assert.deepEqual(ids(urgent), ['a'])
  const critical = routePageRecipients({
    people,
    subject: { type: 'ticket', assigneeId: null },
    severity: 'critical',
    step: 1,
  })
  assert.deepEqual(ids(critical), ['a', 'm'])
  assert.ok(critical.every((r) => r.reason === 'preferences'))
})

test('a ticket goes to its assignee when they take it, and to people on call, before anyone else', () => {
  const people = [admin('a'), member('m'), member('oncall', { onCall: true, tickets: 'off' })]
  const routed = routePageRecipients({
    people,
    subject: { type: 'ticket', assigneeId: 'm' },
    severity: 'critical',
    step: 1,
  })
  assert.deepEqual(
    routed.sort((x, y) => x.userId.localeCompare(y.userId)),
    [
      { userId: 'm', reason: 'assignee' },
      { userId: 'oncall', reason: 'on_call' },
    ],
  )
})

test('an assignee who doesn’t take the severity falls back to preferences and scope', () => {
  const people = [admin('a'), member('m'), member('other')]
  // Members take Emergency only; the ticket is Urgent and assigned to m, so it's the admin's (scope "all").
  const routed = routePageRecipients({
    people,
    subject: { type: 'ticket', assigneeId: 'm' },
    severity: 'urgent',
    step: 1,
  })
  assert.deepEqual(ids(routed), ['a'])
  // A member with "Assigned to me or unassigned" doesn't get someone else's ticket.
  const critical = routePageRecipients({
    people: [admin('a', { tickets: 'off' }), member('m', { tickets: 'off' }), member('other')],
    subject: { type: 'ticket', assigneeId: 'm' },
    severity: 'critical',
    step: 1,
  })
  assert.deepEqual(ids(critical), ['a'])
  assert.equal(critical[0]!.reason, 'nobody_else')
})

test('Page the team ignores Which tickets; monitors go to followers and people who chose all', () => {
  const people = [admin('a', { tickets: 'emergency' }), member('m', { ticketScope: 'mine' }), viewer('v')]
  const manual = routePageRecipients({
    people,
    subject: { type: 'ticket', assigneeId: 'someone' },
    severity: 'critical',
    manual: true,
    step: 1,
  })
  assert.deepEqual(ids(manual), ['a', 'm'])
  const monitor = routePageRecipients({
    people,
    subject: { type: 'monitor', followerIds: ['v'] },
    severity: 'critical',
    step: 1,
  })
  assert.deepEqual(
    monitor.sort((x, y) => x.userId.localeCompare(y.userId)),
    [
      { userId: 'a', reason: 'all_monitors' },
      { userId: 'v', reason: 'follows' },
    ],
  )
  const off = routePageRecipients({
    people: [admin('a', { monitors: 'off' }), member('m', { monitors: 'off' })],
    subject: { type: 'monitor', followerIds: ['m'] },
    severity: 'critical',
    step: 1,
  })
  assert.deepEqual(off, [{ userId: 'a', reason: 'nobody_else' }])
})

test('escalation (step 2) goes to every admin', () => {
  const people = [admin('a1', { tickets: 'off' }), admin('a2'), member('m', { onCall: true })]
  const routed = routePageRecipients({
    people,
    subject: { type: 'ticket', assigneeId: null },
    severity: 'urgent',
    step: 2,
  })
  assert.deepEqual(routed, [
    { userId: 'a1', reason: 'escalation' },
    { userId: 'a2', reason: 'escalation' },
  ])
})

test('channels: connected personal channels that take the severity, browsers and phones by preference', () => {
  const channels = [
    { id: 1, provider: 'telegram' as const, severities: 'urgent' as const, enabled: true, state: 'connected' as const },
    { id: 2, provider: 'ntfy' as const, severities: 'critical' as const, enabled: true, state: 'connected' as const },
    { id: 3, provider: 'ntfy' as const, severities: 'urgent' as const, enabled: true, state: 'pending' as const },
    {
      id: 4,
      provider: 'telegram' as const,
      severities: 'urgent' as const,
      enabled: false,
      state: 'connected' as const,
    },
  ]
  const prefs = { browserPush: 'critical' as const, appPush: 'off' as const }
  const urgent = channelsForPage({ prefs, channels, hasBrowser: true, hasPhone: true, severity: 'urgent' })
  assert.deepEqual(urgent, [{ channel: 'telegram', userChannelId: 1 }])
  const critical = channelsForPage({ prefs, channels, hasBrowser: true, hasPhone: true, severity: 'critical' })
  assert.deepEqual(critical, [
    { channel: 'telegram', userChannelId: 1 },
    { channel: 'ntfy', userChannelId: 2 },
    { channel: 'webpush', userChannelId: null },
  ])
  // An escalation uses every channel that's on, whatever its severity; never ones turned off.
  const every = channelsForPage({
    prefs,
    channels,
    hasBrowser: true,
    hasPhone: true,
    severity: 'urgent',
    everyChannel: true,
  })
  assert.deepEqual(
    every.map((c) => c.channel),
    ['telegram', 'ntfy', 'webpush'],
  )
})

// --- quiet hours -----------------------------------------------------------------------------------------------------

const quiet = { quietStart: '22:00', quietEnd: '07:00', timeZone: 'Africa/Nairobi', quietCritical: true }
// 23:30 in Nairobi (UTC+3) is 20:30 UTC.
const lateEvening = Date.UTC(2026, 11, 10, 20, 30)
const afternoon = Date.UTC(2026, 11, 10, 11, 0)

test('quiet hours cross midnight in the person’s time zone, and end at the right moment', () => {
  assert.equal(quietUntil(quiet, afternoon), null)
  // Ends at 07:00 Nairobi = 04:00 UTC the next day.
  assert.equal(quietUntil(quiet, lateEvening), Date.UTC(2026, 11, 11, 4, 0))
  assert.equal(quietUntil({ ...quiet, quietStart: null, quietEnd: null }, lateEvening), null)
  assert.equal(
    quietUntil({ ...quiet, quietStart: '09:00', quietEnd: '17:00', timeZone: 'UTC' }, afternoon),
    Date.UTC(2026, 11, 10, 17, 0),
  )
})

test('quiet hours hold Urgent but not Critical, unless Critical is held too; escalated Critical always goes', () => {
  assert.deepEqual(quietDecision(quiet, 'urgent', lateEvening), { send: false, until: Date.UTC(2026, 11, 11, 4, 0) })
  assert.deepEqual(quietDecision(quiet, 'critical', lateEvening), { send: true })
  assert.deepEqual(quietDecision({ ...quiet, quietCritical: false }, 'critical', lateEvening), {
    send: false,
    until: Date.UTC(2026, 11, 11, 4, 0),
  })
  assert.deepEqual(quietDecision({ ...quiet, quietCritical: false }, 'critical', lateEvening, { escalation: true }), {
    send: true,
  })
  assert.deepEqual(quietDecision(quiet, 'urgent', lateEvening, { escalation: true }).send, false)
  assert.deepEqual(quietDecision(quiet, 'urgent', afternoon), { send: true })
})

// --- limits, retries, reminders, escalation --------------------------------------------------------------------------

test('per person and channel: 10 messages, then one summary, then nothing until the window passes', () => {
  assert.equal(personCapDecision({ recent: 0, summarySent: false }), 'send')
  assert.equal(personCapDecision({ recent: 9, summarySent: false }), 'send')
  assert.equal(personCapDecision({ recent: 10, summarySent: false }), 'summary')
  assert.equal(personCapDecision({ recent: 11, summarySent: true }), 'skip')
})

test('retries wait 1, 2, 5, 10 and 20 minutes, then give up', () => {
  const t0 = 1_000_000
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((n) => (pageRetryAt(t0, n)! - t0 + 5000) / 60_000),
    [1, 2, 5, 10, 20],
  )
  assert.equal(pageRetryAt(t0, 6), null)
})

test('reminders every 5 (Critical) or 15 (Urgent) minutes; escalation after 10 unacknowledged minutes, once', () => {
  const t0 = Date.UTC(2026, 0, 1)
  assert.equal(nextReminderAt(DEFAULT_PAGE_TIMING, 'critical', t0), t0 + 5 * 60_000)
  assert.equal(nextReminderAt(DEFAULT_PAGE_TIMING, 'urgent', t0), t0 + 15 * 60_000)
  assert.equal(nextReminderAt({ ...DEFAULT_PAGE_TIMING, remindUrgentMinutes: 0 }, 'urgent', t0), null)
  assert.equal(nextEscalationAt(DEFAULT_PAGE_TIMING, 1, t0), t0 + 10 * 60_000)
  assert.equal(nextEscalationAt(DEFAULT_PAGE_TIMING, 2, t0), null)
  assert.equal(nextEscalationAt({ ...DEFAULT_PAGE_TIMING, escalation: false }, 1, t0), null)

  const page = { state: 'open' as const, step: 1, nextEscalationAt: t0 + 10 * 60_000, nextReminderAt: t0 + 5 * 60_000 }
  assert.equal(pageDueAction(page, t0 + 4 * 60_000), null)
  assert.equal(pageDueAction(page, t0 + 5 * 60_000), 'remind')
  assert.equal(pageDueAction(page, t0 + 10 * 60_000), 'escalate')
  assert.equal(pageDueAction({ ...page, step: 2 }, t0 + 10 * 60_000), 'remind')
  assert.equal(pageDueAction({ ...page, state: 'acknowledged' }, t0 + 60 * 60_000), null)
})

// --- messages --------------------------------------------------------------------------------------------------------

const view: PageView = {
  id: 'pg_01jabcdefghjkmnp4f2a9kqz00',
  severity: 'critical',
  source: 'ticket',
  subject: { type: 'ticket', ref: '4F2A9KQZ', urgency: 'Emergency' },
  title: null,
  reporter: null,
  excerpt: null,
  reason: null,
  link: 'https://tickets.example.com/tickets/7',
}

test('Minimal pages say the severity and the reference, nothing a customer wrote', () => {
  const m = pageMessage(view, 'page')
  assert.equal(m.headline, '🚨 Critical: Emergency ticket 4F2A9KQZ')
  assert.deepEqual(m.details, [])
  assert.equal(m.actionable, true)
  const standard = pageMessage(
    { ...view, title: 'Checkout is down', reporter: 'Jane Doe', excerpt: 'Every payment fails.' },
    'page',
  )
  assert.deepEqual(standard.details, ['Checkout is down', 'From Jane Doe', 'Every payment fails.'])
  const ack = pageMessage(view, 'acknowledged', { by: 'Sam', via: 'Telegram' })
  assert.equal(ack.headline, '✅ Acknowledged by Sam (Telegram): Emergency ticket 4F2A9KQZ')
  assert.equal(ack.actionable, false)
})

// --- codes, links and the Telegram webhook ---------------------------------------------------------------------------

test('link codes: 128 random bits that fit a Telegram start parameter; only a hash is kept', async () => {
  const code = newLinkCode()
  assert.match(code, /^[A-Za-z0-9_-]{22}$/)
  assert.notEqual(code, newLinkCode())
  assert.equal(await hashLinkCode(code), await hashLinkCode(code))
  assert.notEqual(await hashLinkCode(code), await hashLinkCode(newLinkCode()))
  assert.match(await hashLinkCode(code), /^[0-9a-f]{64}$/)
  assert.match(newConfirmCode(), /^\d{6}$/)
  assert.equal(telegramStartCode(`/start ${code}`), code)
  assert.equal(telegramStartCode(`/start@TicketerBot ${code}`), code)
  assert.equal(telegramStartCode('/start'), null)
  assert.equal(telegramStartCode('/start short'), null)
  assert.equal(telegramStartCode(`/start ${code} extra`), null)
})

test('the Telegram webhook needs both the hook id and the secret header', () => {
  const expected = { hookId: 'hook-abcdefghijkl', secret: 's3cret-token-value' }
  assert.equal(telegramRequestOk(expected, { hookId: 'hook-abcdefghijkl', secret: 's3cret-token-value' }), true)
  assert.equal(telegramRequestOk(expected, { hookId: 'hook-abcdefghijkl', secret: 's3cret-token-valuX' }), false)
  assert.equal(telegramRequestOk(expected, { hookId: 'hook-other', secret: 's3cret-token-value' }), false)
  assert.equal(telegramRequestOk(expected, { hookId: 'hook-abcdefghijkl', secret: undefined }), false)
  assert.equal(telegramRequestOk(null, { hookId: 'hook-abcdefghijkl', secret: 's3cret-token-value' }), false)
})

test('button data names an action and a page, within Telegram’s 64 bytes', () => {
  const data = pageButtonData('not-urgent', view.id)
  assert.ok(new TextEncoder().encode(data).length <= 64)
  assert.deepEqual(readPageButtonData(data), { action: 'not-urgent', pageId: view.id })
  assert.equal(readPageButtonData('delete:pg_01jabcdefghjkmnp4f2a9kqz00'), null)
  assert.equal(readPageButtonData('ack:pg_../../x'), null)
})

test('signed links: bound to page, delivery and action; expire', async () => {
  const key = crypto.getRandomValues(new Uint8Array(32))
  const now = Date.UTC(2026, 11, 10)
  const p = {
    pageId: view.id,
    deliveryId: '01JABCDEFGHJKMNP4F2A9KQZ00',
    action: 'ack' as const,
    exp: Math.floor(now / 1000) + 3600,
  }
  const sig = await signPageLink(key, p)
  assert.equal(await verifyPageLink(key, p, sig, now), true)
  assert.equal(await verifyPageLink(key, { ...p, action: 'resolve' }, sig, now), false)
  assert.equal(await verifyPageLink(key, { ...p, pageId: 'pg_01jabcdefghjkmnp4f2a9kqz11' }, sig, now), false)
  assert.equal(await verifyPageLink(key, { ...p, deliveryId: '01JABCDEFGHJKMNP4F2A9KQZ11' }, sig, now), false)
  assert.equal(await verifyPageLink(key, { ...p, exp: p.exp + 1 }, sig, now), false)
  assert.equal(await verifyPageLink(key, p, sig, now + 2 * 3600_000), false)
  assert.equal(await verifyPageLink(crypto.getRandomValues(new Uint8Array(32)), p, sig, now), false)
})

// --- dedupe, in the real schema ----------------------------------------------------------------------------------------

test('one open page per subject: the migrations’ partial unique index', async () => {
  const db = createClient({ url: ':memory:' })
  const dir = new URL('../server/db/migrations/sqlite/', import.meta.url)
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    for (const statement of readFileSync(new URL(file, dir), 'utf8').split('--> statement-breakpoint')) {
      if (statement.trim()) await db.execute(statement)
    }
  }
  const insert = (id: string, state: string) =>
    db.execute({
      sql: `insert into pages (id, dedupe_key, source, subject_type, subject_id, severity, state, decision, created_at) values (?, 'ticket:7', 'ticket', 'ticket', '7', 'critical', ?, '{}', 0)`,
      args: [id, state],
    })
  await insert('pg_1', 'resolved')
  await insert('pg_2', 'resolved')
  await insert('pg_3', 'open')
  await assert.rejects(insert('pg_4', 'acknowledged'), /UNIQUE/)
  await assert.rejects(insert('pg_5', 'held'), /UNIQUE/)
  await db.execute(`update pages set state = 'resolved' where id = 'pg_3'`)
  await insert('pg_6', 'held')
  db.close()
})
