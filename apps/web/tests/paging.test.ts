import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  alertMessage,
  alertRetryAt,
  channelPageDecision,
  channelTakesTicket,
  customerPageOutcome,
  DEFAULT_PAGING_CAPS,
  fillAlertTemplate,
  isPageableChange,
  ticketAlertFor,
  type MonitorAlert,
} from '../shared/utils/paging.ts'

const ticket = {
  id: 7,
  reference: '01JABCDEFGHJKMNP4F2A9KQZ',
  title: 'Checkout is down',
  info: 'Every payment fails.\n\nCard 4242 declined. ' + 'x'.repeat(400),
  reporter: 'Jane Doe',
}

test('pages a new urgent ticket and raises, never lowering or Default', () => {
  assert.equal(isPageableChange('Urgent', null), true)
  assert.equal(isPageableChange('Emergency', null), true)
  assert.equal(isPageableChange('Default', null), false)
  assert.equal(isPageableChange('Emergency', 'Urgent'), true)
  assert.equal(isPageableChange('Urgent', 'Default'), true)
  assert.equal(isPageableChange('Urgent', 'Emergency'), false)
  assert.equal(isPageableChange('Default', 'Emergency'), false)
  assert.equal(isPageableChange('Urgent', 'Urgent'), false)
})

test('channel rules: off, Emergency only, or both', () => {
  assert.equal(channelTakesTicket('off', 'Emergency'), false)
  assert.equal(channelTakesTicket('emergency', 'Urgent'), false)
  assert.equal(channelTakesTicket('emergency', 'Emergency'), true)
  assert.equal(channelTakesTicket('urgent', 'Urgent'), true)
  assert.equal(channelTakesTicket('urgent', 'Emergency'), true)
})

test('the team always pages; guests only when allowed; customers within the caps', () => {
  const none = { requesterHour: 0, requesterDay: 0, customersHour: 0 }
  const caps = DEFAULT_PAGING_CAPS
  assert.equal(customerPageOutcome('team', caps, { requesterHour: 99, requesterDay: 99, customersHour: 99 }), 'paged')
  assert.equal(customerPageOutcome('guest', caps, none), 'guest', 'guest paging is off by default')
  assert.equal(customerPageOutcome('guest', { ...caps, guestTickets: true }, none), 'paged')
  assert.equal(customerPageOutcome('customer', caps, none), 'paged')
  assert.equal(
    customerPageOutcome('customer', caps, { ...none, requesterHour: 1 }),
    'capped',
    'one an hour per customer',
  )
  assert.equal(
    customerPageOutcome('customer', { ...caps, customerPerHour: 10 }, { ...none, requesterHour: 3, requesterDay: 5 }),
    'capped',
    'five a day',
  )
  assert.equal(
    customerPageOutcome('customer', caps, { ...none, customersHour: 10 }),
    'capped',
    'ten an hour for everyone',
  )
  assert.equal(customerPageOutcome('guest', { ...caps, guestTickets: true }, { ...none, requesterHour: 1 }), 'capped')
})

test('a channel sends 20 pages in 10 minutes, then pauses with one summary and holds the rest', () => {
  const now = 1_000_000_000
  assert.equal(channelPageDecision({ recentPages: 0, pausedAt: null, now }), 'send')
  assert.equal(channelPageDecision({ recentPages: 19, pausedAt: null, now }), 'send')
  assert.equal(channelPageDecision({ recentPages: 20, pausedAt: null, now }), 'pause', 'the 21st becomes a summary')
  assert.equal(
    channelPageDecision({ recentPages: 3, pausedAt: now - 60_000, now }),
    'hold',
    'paused: held even after the count drops',
  )
  assert.equal(
    channelPageDecision({ recentPages: 3, pausedAt: now - 10 * 60_000, now }),
    'send',
    'the pause ends after the window',
  )
})

test('retries wait 1, 2, 4 and 8 minutes (a little early)', () => {
  assert.deepEqual(
    [1, 2, 3, 4].map((n) => (alertRetryAt(0, n) + 5000) / 60_000),
    [1, 2, 4, 8],
  )
})

test('Minimal content: urgency, reference and link only', () => {
  const a = ticketAlertFor('minimal', ticket, 'Emergency', false, 'https://tickets.example.com/tickets/7')
  assert.deepEqual(a.ticket, { id: 7, ref: '4F2A9KQZ', title: null, reporter: null, excerpt: null })
  const m = alertMessage(a)
  assert.equal(m.text, '🚨 Emergency ticket 4F2A9KQZ')
  assert.equal(m.details, 'https://tickets.example.com/tickets/7')
  const all = JSON.stringify({ a, m })
  assert.ok(!all.includes('Checkout') && !all.includes('Jane') && !all.includes('payment'))
})

test('Standard content: title, reporter and at most 300 characters', () => {
  const a = ticketAlertFor('standard', ticket, 'Urgent', true, 'https://tickets.example.com/tickets/7')
  assert.equal(a.ticket.title, 'Checkout is down')
  assert.equal(a.ticket.reporter, 'Jane Doe')
  assert.equal(a.ticket.excerpt!.length, 300)
  assert.ok(a.ticket.excerpt!.startsWith('Every payment fails. Card 4242'))
  const m = alertMessage(a)
  assert.equal(m.text, '⚠️ Ticket 4F2A9KQZ raised to Urgent: Checkout is down')
  assert.equal(m.values.urgency, 'Urgent')
  assert.equal(m.webhookType, 'ticket.urgent')
})

test('monitor messages are unchanged', () => {
  const down: MonitorAlert = {
    kind: 'down',
    monitor: { id: 1, name: 'API', url: 'https://api.example.com' },
    error: 'Answered 502',
    status: 502,
    since: '2026-12-10T09:00:00.000Z',
    downFor: 0,
    link: 'https://tickets.example.com/monitoring',
  }
  const m = alertMessage(down)
  assert.equal(m.text, '🔴 API is down: Answered 502')
  assert.equal(m.details, 'Error: Answered 502\nhttps://tickets.example.com/monitoring')
  assert.equal(m.webhookType, 'monitor.down')
  assert.equal(m.values.status, 'down')
  assert.equal(alertMessage({ ...down, kind: 'up', downFor: 4 }).text, '🟢 API is back up after 4 min')
  assert.equal(alertMessage({ ...down, kind: 'up', downFor: 4 }).details, 'https://tickets.example.com/monitoring')
})

test('summaries say how many more', () => {
  assert.match(
    alertMessage({ kind: 'summary', reason: 'release', count: 12, until: null, link: 'x' }).text,
    /12 more urgent tickets came in/,
  )
  assert.match(
    alertMessage({ kind: 'summary', reason: 'pause', count: 1, until: '2026-12-10T14:32:00.000Z', link: 'x' }).text,
    /1 more urgent ticket: .*until 14:32 UTC/,
  )
})

test('templates escape for JSON and URLs, and leave unknown placeholders', () => {
  const values = { title: 'Say "hi" & go', ticket: 'AB' }
  assert.equal(fillAlertTemplate('{"t":"{{title}}"}', values, 'json'), '{"t":"Say \\"hi\\" & go"}')
  assert.equal(
    fillAlertTemplate('https://x.example.com/?t={{title}}&r={{ticket}}', values, 'url'),
    'https://x.example.com/?t=Say%20%22hi%22%20%26%20go&r=AB',
  )
  assert.equal(fillAlertTemplate('{{nope}} {{ ticket }}', values, 'text'), '{{nope}} AB')
})
