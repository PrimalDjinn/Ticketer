import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
  type Browser,
  type Route,
  request as apiRequest,
} from '@playwright/test'
import { createHash, randomBytes } from 'node:crypto'
import { NATIVE_APP } from '../../shared/utils/native-app'
import { zonedNow } from '../../shared/utils/queue'
import { ADMIN, PEOPLE, authFile, journey, roleContexts, sidebar, type Role } from '../helpers'

/**
 * Package 3 of the UX overhaul (design/ux/decisions.md): Home. What qualifies for each list (docs/use/home.md), real
 * totals, Take that can't overwrite someone else's claim, the page alert, setup, every role, phones, and loading,
 * error and empty states. Journeys: take the next unassigned chat in 1 click; acknowledge a page in 1.
 */
test.describe.configure({ mode: 'serial' })

let contexts: Record<Role, BrowserContext>
let guest: BrowserContext
let browserRef: Browser
/** Visitors who started a chat: each a guest from an address of its own (playwright.config.ts trusts the header). */
const visitors: BrowserContext[] = []
let address = 10
const pages = {} as Record<Role, Page>
let origin = { origin: '' }
const ids = {} as Record<Role, string>
const names = {} as Record<Role, string>

type Queue = QueueLike
interface QueueLike {
  pages: { id: string; subject: { label: string } }[]
  sections: Record<'needsYou' | 'unassignedChats' | 'unassignedTickets' | 'waiting' | 'comingUp', Row[]>
  totals: {
    needsYou: { all: number; chat: number; ticket: number; task: number; mention: number }
    unassignedChats: number
    unassignedTickets: number
    comingUp: number
    pages: number
  }
  byKind: Record<string, Row[]>
  today: string
  timeZone: string
  setup: unknown[] | null
}
interface Row {
  key: string
  kind: string
  id: number
  title: string
  meta: string
  mentions?: number
  mentionId?: number
  to?: string | null
}

test.beforeAll(async ({ browser, baseURL }) => {
  contexts = await roleContexts(browser)
  origin = { origin: new URL(baseURL!).origin }
  for (const role of Object.keys(contexts) as Role[]) {
    const me = (await (await contexts[role].request.get('/api/account')).json()) as {
      user: { id: string; name: string; displayName?: string | null }
    }
    ids[role] = me.user.id
    names[role] = me.user.displayName || me.user.name
    pages[role] = await contexts[role].newPage()
  }
  browserRef = browser
  guest = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': `203.0.113.${address++}` } })
})

test.afterAll(async () => {
  for (const context of [...Object.values(contexts ?? {}), ...visitors]) await context.close()
  await guest?.close()
})

const queue = async (request: APIRequestContext) => (await (await request.get('/api/me/queue')).json()) as Queue
const keys = (rows: Row[]) => rows.map((r) => r.key)

/**
 * A visitor (a guest, from an address of their own) starts a chat; returns its id. People outside the team may start
 * 5 chats an hour, per person and per address, so each chat gets a new visitor. `customers` is how they write again.
 */
const customers = new Map<number, APIRequestContext>()
async function startChat(subject: string) {
  const visitor = await browserRef.newContext({ extraHTTPHeaders: { 'x-forwarded-for': `203.0.113.${address++}` } })
  visitors.push(visitor)
  const r = await visitor.request.post('/api/conversations', {
    multipart: { subject, body: `${subject}?` },
    headers: origin,
  })
  expect(r.ok(), `chat: ${r.status()} ${await r.text()}`).toBe(true)
  const id = ((await r.json()) as { id: number }).id
  customers.set(id, visitor.request)
  return id
}
async function say(request: APIRequestContext, chat: number, body: string, internal = false) {
  const r = await request.post(`/api/conversations/${chat}/messages`, {
    multipart: { body, internal: String(internal) },
    headers: origin,
  })
  expect(r.ok(), `message: ${r.status()} ${await r.text()}`).toBe(true)
}
async function assign(kind: 'conversations' | 'tickets', id: number, role: Role) {
  const r = await contexts.admin.request.patch(`/api/${kind}/${id}`, {
    data: { assigneeId: ids[role] },
    headers: origin,
  })
  expect(r.ok(), `assign: ${r.status()}`).toBe(true)
}
async function newTicket(request: APIRequestContext, title: string, urgency?: string) {
  const r = await request.post('/api/tickets', {
    multipart: { title, info: `${title}.`, ...(urgency ? { urgency } : {}) },
    headers: origin,
  })
  expect(r.ok(), `ticket: ${r.status()}`).toBe(true)
  return ((await r.json()) as { id: number }).id
}
async function comment(request: APIRequestContext, ticket: number, body: string, extra: Record<string, string> = {}) {
  const r = await request.post(`/api/tickets/${ticket}/comments`, { multipart: { body, ...extra }, headers: origin })
  expect(r.ok(), `comment: ${r.status()} ${await r.text()}`).toBe(true)
}
/** The member pages the team (people may do it 10 times an hour; the Paging spec pages as the admin). */
async function openPage(subjectId: number, severity: 'urgent' | 'critical' = 'critical') {
  const r = await contexts.member.request.post('/api/pages', {
    data: { subjectType: 'ticket', subjectId, severity, reason: 'e2e' },
    headers: origin,
  })
  expect(r.ok(), `page: ${r.status()} ${await r.text()}`).toBe(true)
  return ((await r.json()) as { id: string }).id
}
/** A touch target on a phone: at least 44 px tall. */
async function tall(l: Locator) {
  const box = await l.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.height).toBeGreaterThanOrEqual(44)
}
const section = (page: Page, id: string) => page.locator(`[data-queue="${id}"]`)
const row = (page: Page, id: string, title: string) => section(page, id).locator('[data-queue-row]', { hasText: title })

// --- What qualifies ----------------------------------------------------------------------------------------------------

test('a chat needs you while its customer waits for the team; reading it or an internal note doesn’t answer it', async () => {
  const member = contexts.member.request
  const chat = await startChat('Refund for a double charge')
  await assign('conversations', chat, 'member')
  const key = `chat:${chat}`
  expect(keys((await queue(member)).sections.needsYou)).toContain(key)
  // Reading it isn't answering it.
  await member.post(`/api/conversations/${chat}/read`, { headers: origin })
  await say(member, chat, 'Checking with billing.', true)
  let q = await queue(member)
  expect(keys(q.sections.needsYou)).toContain(key)
  expect(q.sections.needsYou.find((r) => r.key === key)!.meta).toContain('waiting for a reply')
  // A public reply: now it waits on the customer.
  await say(member, chat, 'Refunded, it shows in 3 days.')
  q = await queue(member)
  expect(keys(q.sections.needsYou)).not.toContain(key)
  expect(keys(q.sections.waiting)).toContain(key)
  // The customer writes again: it needs you again.
  await say(customers.get(chat)!, chat, 'Thanks! And the second one?')
  expect(keys((await queue(member)).sections.needsYou)).toContain(key)
})

test('all assigned Open tickets need you, including a manually reopened ticket; Pending waits on them', async () => {
  const member = contexts.member.request
  // From the customer, so their comment is a reply from outside the team. (People outside the team may open 5 tickets
  // an hour; the other tests' tickets come from the team.)
  const ticket = await newTicket(contexts.external.request, 'Invoice shows the wrong company name')
  await assign('tickets', ticket, 'member')
  const key = `ticket:${ticket}`
  let q = await queue(member)
  expect(q.sections.needsYou.find((r) => r.key === key)?.meta).toContain('Open: needs your attention')
  await comment(member, ticket, 'Which invoice number?')
  q = await queue(member)
  expect(keys(q.sections.needsYou)).not.toContain(key)
  expect(keys(q.sections.waiting)).toContain(key)
  await comment(contexts.external.request, ticket, 'INV-2041')
  // An internal note isn't a reply to them.
  await comment(member, ticket, 'Asked finance.', { internal: 'true' })
  q = await queue(member)
  expect(q.sections.needsYou.find((r) => r.key === key)?.meta).toContain('Open: needs your attention')
  await contexts.admin.request.patch(`/api/tickets/${ticket}`, { data: { status: 'Pending' }, headers: origin })
  q = await queue(member)
  expect(keys(q.sections.needsYou)).not.toContain(key)
  expect(keys(q.sections.waiting)).toContain(key)
  await comment(member, ticket, 'Team replied last')
  await contexts.admin.request.patch(`/api/tickets/${ticket}`, { data: { status: 'Open' }, headers: origin })
  q = await queue(member)
  expect(keys(q.sections.needsYou)).toContain(key)
  expect(keys(q.sections.waiting)).not.toContain(key)
})

test('a copied chat with a team reply remains actionable as an Open ticket', async () => {
  const chat = await startChat('Copied queue chat')
  await assign('conversations', chat, 'member')
  await say(contexts.member.request, chat, 'We need a ticket to investigate.')
  const response = await contexts.member.request.post(`/api/conversations/${chat}/ticket`, {
    data: { copyMessages: true },
    headers: origin,
  })
  expect(response.ok()).toBe(true)
  const { ticket } = await response.json()
  expect(keys((await queue(contexts.member.request)).byKind.ticket!)).toContain(`ticket:${ticket.id}`)
})

test('a mention about a row already there marks it; others are one row per subject; totals count each once', async () => {
  const member = contexts.member.request
  const mine = await newTicket(contexts.admin.request, 'Export to Excel drops accents')
  await assign('tickets', mine, 'member')
  const other = await newTicket(contexts.admin.request, 'VAT on invoices')
  for (const ticket of [mine, other, other])
    await comment(contexts.admin.request, ticket, `@${names.member} can you check?`, {
      internal: 'true',
      mentions: ids.member,
    })
  const q = await queue(member)
  const marked = q.sections.needsYou.find((r) => r.key === `ticket:${mine}`)!
  expect(marked.kind).toBe('ticket')
  expect(marked.mentions).toBe(1)
  expect(keys(q.sections.needsYou)).not.toContain(`ticket:${other}`)
  const pooled = q.sections.unassignedTickets.find((r) => r.key === `ticket:${other}`)!
  expect(pooled.mentions).toBe(2)
  const page = pages.member
  await page.goto('/')
  const poolRow = row(page, 'unassigned-tickets', 'VAT on invoices')
  await expect(poolRow).toContainText('mentioned you')
  await poolRow.getByRole('button', { name: /^Dismiss mentions/ }).click()
  await expect(poolRow).not.toContainText('mentioned you')
  await expect
    .poll(async () => (await queue(member)).sections.unassignedTickets.find((r) => r.id === other)?.mentions)
    .toBeUndefined()
  const mineRow = row(page, 'needs-you', 'Export to Excel drops accents')
  await mineRow.getByRole('link').click()
  await expect(page).toHaveURL(new RegExp(`/tickets/${mine}$`))
  await expect
    .poll(async () => (await queue(member)).byKind.ticket!.find((r) => r.id === mine)?.mentions)
    .toBeUndefined()
  expect(new Set(keys(q.sections.needsYou)).size).toBe(q.sections.needsYou.length)
  expect(q.totals.needsYou.all).toBe(
    q.totals.needsYou.chat + q.totals.needsYou.ticket + q.totals.needsYou.task + q.totals.needsYou.mention,
  )
})

test('deleted-subject mentions offer dismissal instead of a dead link', async () => {
  const ticket = await newTicket(contexts.admin.request, 'Deleted mention subject')
  await comment(contexts.admin.request, ticket, 'Check this', { internal: 'true', mentions: ids.member })
  expect((await contexts.admin.request.delete(`/api/tickets/${ticket}`, { headers: origin })).ok()).toBe(true)
  const q = await queue(contexts.member.request)
  const mention = q.byKind.mention!.find((r) => r.key === `ticket:${ticket}`)!
  expect(mention.to).toBeNull()
  const page = pages.member
  await page.goto('/')
  const item = page.locator(`[data-queue-row][data-key="ticket:${ticket}"]`)
  await expect(item).toContainText('Item no longer available')
  await expect(item.getByRole('link')).toHaveCount(0)
  await item.getByRole('button', { name: /^Dismiss mentions/ }).click()
  await expect(item).toHaveCount(0)
})

test('people outside the team and guests get no queue, pages or team data', async () => {
  const chat = await guest.request.post('/api/conversations', {
    multipart: { subject: 'Hello', body: 'Anyone there?' },
    headers: origin,
  })
  expect(chat.ok()).toBe(true)
  for (const [who, request] of [
    ['external', contexts.external.request],
    ['guest', guest.request],
  ] as const) {
    expect([401, 403, 404], who).toContain((await request.get('/api/me/queue')).status())
    for (const kind of ['tickets', 'conversations'])
      expect([401, 403, 404], `${who} take`).toContain(
        (await request.post(`/api/${kind}/1/take`, { headers: origin })).status(),
      )
    const html = await (await request.get('/')).text()
    // "VAT on invoices" is a teammate's private ticket.
    for (const word of ['Needs you', 'Unassigned chats', 'VAT on invoices', 'data-page-alert'])
      expect(html.includes(word), `${who}: ${word}`).toBe(false)
  }
  // Viewers read, but can't take.
  expect((await contexts.viewer.request.post('/api/tickets/1/take', { headers: origin })).status()).toBe(403)
  // The customer's Home is theirs: tickets, chats, status; nothing of the team.
  await pages.external.goto('/')
  await expect(pages.external.getByRole('heading', { name: 'Your tickets' })).toBeVisible()
  await expect(pages.external.locator('[data-queue]')).toHaveCount(0)
})

// --- Take ----------------------------------------------------------------------------------------------------------

test('two people take the same chat or ticket at once: one wins, the other is told who', async () => {
  for (const kind of ['conversations', 'tickets'] as const) {
    const id =
      kind === 'conversations' ? await startChat('Two takers') : await newTicket(contexts.admin.request, 'Two takers')
    const [a, b] = await Promise.all([
      contexts.admin.request.post(`/api/${kind}/${id}/take`, { headers: origin }),
      contexts.member.request.post(`/api/${kind}/${id}/take`, { headers: origin }),
    ])
    expect([a.status(), b.status()].sort(), kind).toEqual([200, 409])
    const [winner, loser] = a.status() === 200 ? (['admin', b] as const) : (['member', a] as const)
    expect(((await loser.json()) as { message: string }).message).toBe(`${names[winner]} took it first`)
    const detail = (await (await contexts.admin.request.get(`/api/${kind}/${id}`)).json()) as {
      assigneeId?: string | null
      ticket?: { assigneeId: string | null }
    }
    expect(detail.assigneeId ?? detail.ticket?.assigneeId, kind).toBe(ids[winner])
    // Taking what's already yours is fine.
    expect((await contexts[winner].request.post(`/api/${kind}/${id}/take`, { headers: origin })).status()).toBe(200)
  }
})

test('journey: take the next unassigned chat in 1 click from Home; it opens, assigned to you', async () => {
  const chat = await startChat('Is the API down?')
  const page = pages.member
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const chats = section(page, 'unassigned-chats')
  await expect(chats).toHaveAttribute('data-queue-state', 'ready')
  // Oldest first: take whichever is first; this one is somewhere in the list.
  await expect(row(page, 'unassigned-chats', 'Is the API down?')).toBeVisible()
  const first = chats.locator('[data-queue-row]').first()
  const firstKey = (await first.getAttribute('data-key'))!
  const j = journey(page)
  await j.click(first.getByRole('button', { name: /^Take / }))
  const id = Number(firstKey.split(':')[1])
  await expect(page).toHaveURL(new RegExp(`/conversations\\?c=${id}$`))
  expect(j.clicks).toBe(1)
  const detail = (await (await contexts.member.request.get(`/api/conversations/${id}`)).json()) as {
    assigneeId: string
  }
  expect(detail.assigneeId).toBe(ids.member)
  // The rest are still there to take, this one included if it wasn't first.
  if (id !== chat) await contexts.member.request.post(`/api/conversations/${chat}/take`, { headers: origin })
})

test('Take after someone else got there first: Home says who and drops the row', async () => {
  const chat = await startChat('Password reset email never arrives')
  const page = pages.member
  await page.goto('/')
  const target = row(page, 'unassigned-chats', 'Password reset email never arrives')
  await expect(target).toBeVisible()
  // Hold Home's view still (as on a slow connection) while the admin takes it.
  const snapshot = await (await contexts.member.request.get('/api/me/queue')).json()
  await page.route('**/api/me/queue', (r) => r.fulfill({ json: snapshot }))
  expect((await contexts.admin.request.post(`/api/conversations/${chat}/take`, { headers: origin })).ok()).toBe(true)
  await page.waitForTimeout(1200)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await expect(target).toBeVisible()
  await target.getByRole('button', { name: /^Take / }).click()
  // The toast (and its announcement for screen readers).
  await expect(page.getByText(`${names.admin} took it first`).first()).toBeVisible()
  await expect(target).toHaveCount(0)
  await expect(page).toHaveURL(/\/$/)
})

// --- Pages ---------------------------------------------------------------------------------------------------------

test('journey: acknowledge a page from Home in 1 click; viewers see it without Acknowledge', async () => {
  const ticket = await newTicket(contexts.admin.request, 'Checkout failing for card payments')
  const pageId = await openPage(ticket)
  // Viewer: the alert, read-only.
  await pages.viewer.goto('/')
  const viewerAlert = pages.viewer.locator('[data-page-alert]')
  await expect(viewerAlert).toContainText('Checkout failing for card payments')
  await expect(viewerAlert.getByRole('button', { name: /^Acknowledge/ })).toHaveCount(0)
  await expect(pages.viewer.getByRole('button', { name: /^Take / })).toHaveCount(0)
  await expect(pages.viewer.getByRole('heading', { name: 'For you' })).toBeVisible()

  const page = pages.member
  await page.goto('/')
  const alert = page.locator('[data-page-alert]')
  await expect(alert).toContainText('Checkout failing for card payments: nobody has acknowledged')
  const j = journey(page)
  await j.click(alert.getByRole('button', { name: /^Acknowledge/ }))
  await expect
    .poll(
      async () =>
        ((await (await contexts.admin.request.get(`/api/pages/${pageId}`)).json()) as { page: { state: string } }).page
          .state,
    )
    .toBe('acknowledged')
  expect(j.clicks).toBe(1)
  // Gone (with no other page waiting, the whole alert goes).
  await expect(page.getByText('Checkout failing for card payments: nobody has acknowledged')).toHaveCount(0)
})

test('the alert shows critical pages first and counts the rest', async () => {
  const urgent = await openPage(await newTicket(contexts.admin.request, 'Slow search'), 'urgent')
  const critical = await openPage(await newTicket(contexts.admin.request, 'Nobody can sign in'))
  const q = await queue(contexts.member.request)
  expect(q.pages.map((p) => p.id).slice(0, 2)).toEqual([critical, urgent])
  expect(q.totals.pages).toBeGreaterThanOrEqual(2)
  const page = pages.member
  await page.goto('/')
  await expect(page.locator('[data-page-alert]')).toContainText('Nobody can sign in')
  await expect(page.locator('[data-page-alert]')).toContainText(/\d+ more pages? waits?/)
  for (const id of [critical, urgent]) await contexts.admin.request.post(`/api/pages/${id}/ack`, { headers: origin })
})

// --- States --------------------------------------------------------------------------------------------------------

test('Home never says “nothing to do” when it couldn’t load: loading, failed with Try again, out of date', async () => {
  const page = pages.member
  let mode: 'hold' | 'fail' | 'pass' = 'hold'
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  const handler = async (r: Route) => {
    if (mode === 'hold') await gate
    if (mode === 'fail') return r.fulfill({ status: 500, json: { message: 'boom' } })
    return r.continue()
  }
  await page.route('**/api/me/queue', handler)
  // Arrive in the browser, so Home loads there (a first load is on the server).
  await page.goto('/my-tasks')
  // Wait for the app to take over the page, so the click navigates in it (a full load would render Home on the
  // server), and prove it did: the marker survives.
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => ((window as unknown as { e2eMarker: number }).e2eMarker = 1))
  await sidebar(page, 'Main').getByRole('link', { name: 'Home' }).click()
  await expect(section(page, 'needs-you')).toHaveAttribute('data-queue-state', 'loading')
  expect(await page.evaluate(() => (window as unknown as { e2eMarker?: number }).e2eMarker)).toBe(1)
  await expect(page.getByText('Nothing is waiting on you.')).toHaveCount(0)
  mode = 'fail'
  release()
  await expect(page.locator('[data-home-state="failed"]')).toContainText('Couldn’t load your work')
  await expect(page.locator('[data-queue]')).toHaveCount(0)
  await expect(page.getByText(/Nothing is waiting|Every chat has someone/)).toHaveCount(0)
  mode = 'pass'
  await page.locator('[data-home-state="failed"]').getByRole('button', { name: 'Try again' }).click()
  await expect(section(page, 'needs-you')).toHaveAttribute('data-queue-state', 'ready')
  const shown = await page.locator('[data-queue-row]').count()
  // A refresh that fails (after a new ticket arrives) keeps what was there, with a note.
  mode = 'fail'
  await newTicket(contexts.admin.request, 'Refresh me')
  await expect(page.locator('[data-home-state="stale"]')).toContainText('This may be out of date')
  expect(await page.locator('[data-queue-row]').count()).toBe(shown)
  mode = 'pass'
  await page.locator('[data-home-state="stale"]').getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('[data-home-state="stale"]')).toHaveCount(0)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('Waiting on others starts closed; the numbers are one line of links', async () => {
  // Something waiting on someone else: a ticket the member answered last.
  const ticket = await newTicket(contexts.admin.request, 'Dark mode for the portal')
  await assign('tickets', ticket, 'member')
  await comment(contexts.member.request, ticket, 'On the roadmap; we’ll tell you when.')
  const page = pages.member
  await page.goto('/')
  const toggle = section(page, 'waiting').getByRole('button', { name: /Waiting on others/ })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(section(page, 'waiting').locator('[data-queue-row]')).toHaveCount(0)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(section(page, 'waiting').locator('[data-queue-row]').first()).toBeVisible()
  const headline = page.locator('[data-headline]')
  await expect(headline.getByRole('link')).toHaveCount(3)
  await expect(headline.getByRole('link', { name: /unassigned chats/ })).toHaveAttribute(
    'href',
    '/conversations?view=unassigned',
  )
})

test('an admin with setup left sees one setup row below the work, and can hide it', async () => {
  const page = pages.admin
  await page.goto('/')
  const setup = page.locator('[data-setup]')
  // Email isn't set up on the e2e server; there's work, so setup doesn't lead.
  await expect(setup).toHaveAttribute('data-setup', 'row')
  await expect(setup).toContainText('Next: set up email')
  await setup.getByRole('button', { name: 'Hide' }).click()
  await expect(setup).toHaveCount(0)
  // Remembered in a cookie, so the server renders it hidden too.
  expect(await (await contexts.admin.request.get('/')).text()).not.toContain('data-setup')
  await page.reload()
  await expect(page.locator('[data-setup]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Show setup' }).click()
  await expect(page.locator('[data-setup]')).toBeVisible()
  // Members never see it.
  await pages.member.goto('/')
  await expect(section(pages.member, 'needs-you')).toBeVisible()
  await expect(pages.member.locator('[data-setup]')).toHaveCount(0)
})

test('phones: the alert, then Needs you, then Unassigned chats within two screens; 44 px Take; nothing sideways', async () => {
  const ticket = await newTicket(contexts.admin.request, 'Phones see this page')
  const pageId = await openPage(ticket)
  const chat = await startChat('Phone chat')
  const page = pages.member
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/')
    await expect(page.locator('[data-page-alert]')).toBeVisible()
    await tall(page.locator('[data-page-alert]').getByRole('button', { name: /^Acknowledge/ }))
    const chats = section(page, 'unassigned-chats')
    await expect(chats).toHaveAttribute('data-queue-state', 'ready')
    const top = await chats.evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
    expect(top, `${width}: unassigned chats`).toBeLessThan(844 * 2)
    await tall(chats.getByRole('button', { name: /^Take / }).first())
    // Three rows per list on a phone, then Show all.
    const needs = section(page, 'needs-you')
    if ((await needs.locator('[data-queue-row]').count()) > 3) {
      await expect(needs.locator('[data-queue-row]:visible')).toHaveCount(3)
      await needs.getByRole('button', { name: /^Show all/ }).click()
      await expect
        .poll(() => needs.locator('[data-queue-row]:visible').count())
        .toBe(await needs.locator('[data-queue-row]').count())
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    // Inside the scrolling panel too: every section and the alert end within the screen.
    const rights = await page
      .locator('[data-queue], [data-page-alert]')
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().right)))
    for (const right of rights) expect(right, `${width}: a section overflows`).toBeLessThanOrEqual(width)
    // The alert's text keeps its width: its actions go under it.
    const alertText = page.locator('[data-page-alert] p').first()
    expect((await alertText.boundingBox())!.width).toBeGreaterThan(width / 2)
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  await contexts.admin.request.post(`/api/pages/${pageId}/ack`, { headers: origin })
  await contexts.admin.request.post(`/api/conversations/${chat}/take`, { headers: origin })
})

// Last: it gives the admin many tasks.
test('tasks: undated ones don’t crowd out due ones, Coming up is the next 7 days, and totals are real', async () => {
  const admin = contexts.admin.request
  const created = await admin.post('/api/projects', { data: { name: 'Zeta queue', key: 'ZQ' }, headers: origin })
  expect(created.ok()).toBe(true)
  const today = (await queue(admin)).today
  const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const task = async (title: string, dueDate?: string) => {
    const r = await admin.post('/api/projects/ZQ/tasks', {
      data: { title, assigneeId: ids.admin, ...(dueDate ? { dueDate } : {}) },
      headers: origin,
    })
    expect(r.ok(), `task: ${r.status()}`).toBe(true)
  }
  // More undated tasks than the old 40-task cap, made first.
  for (let i = 0; i < 41; i++) await task(`Someday ${i}`)
  await task('Overdue report', day(-2))
  for (let i = 0; i < 26; i++) await task(`Due today ${i}`, day(0))
  await task('In three days', day(3))
  await task('In ten days', day(10))
  const q = await queue(admin)
  const titles = q.sections.needsYou.map((r) => r.title)
  expect(titles).toContain('Overdue report')
  expect(titles.some((t) => t.startsWith('Someday'))).toBe(false)
  expect(q.sections.needsYou.length).toBeLessThanOrEqual(25)
  expect(q.totals.needsYou.task).toBe(27)
  expect(q.sections.comingUp.map((r) => r.title)).toEqual(['In three days'])
  expect(q.totals.comingUp).toBe(1)
  // The overdue task is the oldest due: first among the tasks.
  expect(q.sections.needsYou.filter((r) => r.kind === 'task')[0]!.title).toBe('Overdue report')
  // Home's Needs you shows the real total, though it lists 25 at most.
  await pages.admin.goto('/')
  await expect(section(pages.admin, 'needs-you').getByLabel(`${q.totals.needsYou.all} in total`)).toBeVisible()
  expect(q.totals.needsYou.all).toBeGreaterThan(25)
})

test('kind filters keep a waiting chat visible even when older tasks fill the mixed excerpt', async () => {
  const chat = await startChat('Filter independent chat')
  await assign('conversations', chat, 'admin')
  const page = pages.admin
  await page.goto('/')
  const needs = section(page, 'needs-you')
  await expect(needs.getByRole('button', { name: /^Chats / })).toBeVisible()
  await needs.getByRole('button', { name: /^Chats / }).click()
  await expect(needs.locator(`[data-key="chat:${chat}"]`)).toBeVisible()
  await expect(needs.getByRole('link', { name: 'All chats' })).toHaveAttribute('href', '/conversations?view=mine')
  await contexts.admin.request.patch(`/api/conversations/${chat}`, { data: { status: 'closed' }, headers: origin })
})

test('account zone takes precedence over browser hint and invalid hints fall back', async () => {
  const context = await browserRef.newContext({ storageState: authFile('member'), timezoneId: 'America/Los_Angeles' })
  try {
    const request = context.request
    await context.addCookies([{ name: 'tenzi-home-zone', value: 'Invalid/Zone', url: origin.origin }])
    expect((await queue(request)).timeZone).toBe('UTC')
    const page = await context.newPage()
    await page.goto('/')
    await expect.poll(async () => (await queue(request)).timeZone).toBe('America/Los_Angeles')
    expect((await request.patch('/api/account', { data: { timeZone: 'Africa/Nairobi' }, headers: origin })).ok()).toBe(
      true,
    )
    expect((await queue(request)).timeZone).toBe('Africa/Nairobi')
    await page.reload()
    const q = await queue(request)
    await expect(page.locator('time').first()).toHaveAttribute('datetime', new RegExp(`^${q.today}T00:00:00`))
  } finally {
    await context.request.patch('/api/account', { data: { timeZone: null }, headers: origin })
    await context.close()
  }
})

test('native bearer requests without cookies use the device zone unless the account sets one', async () => {
  const verifier = randomBytes(32).toString('base64url')
  const authorization = await contexts.member.request.post('/api/oauth/authorize', {
    headers: origin,
    data: {
      response_type: 'code',
      client_id: NATIVE_APP.clientId,
      redirect_uri: NATIVE_APP.redirectUris[0],
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      scope: NATIVE_APP.scope,
      approve: true,
    },
  })
  expect(authorization.ok()).toBe(true)
  const code = new URL((await authorization.json()).redirect).searchParams.get('code')
  expect(code).toBeTruthy()
  const native = await apiRequest.newContext({
    baseURL: origin.origin,
    extraHTTPHeaders: { origin: NATIVE_APP.origins[0] },
  })
  try {
    const exchanged = await native.post('/oauth/token', {
      data: {
        grant_type: 'authorization_code',
        client_id: NATIVE_APP.clientId,
        redirect_uri: NATIVE_APP.redirectUris[0],
        code,
        code_verifier: verifier,
      },
    })
    expect(exchanged.ok()).toBe(true)
    const { access_token } = await exchanged.json()
    // Node fetch does not keep a cookie jar, even if the token exchange returned a Set-Cookie header.
    const headers = { authorization: `Bearer ${access_token}`, origin: NATIVE_APP.origins[0] }
    const queueUrl = (timeZone: string) => `${origin.origin}/api/me/queue?${new URLSearchParams({ timeZone })}`
    const get = async (timeZone: string) => {
      const response = await fetch(queueUrl(timeZone), { headers })
      expect(response.ok).toBe(true)
      return (await response.json()) as Queue
    }
    for (const zone of ['Africa/Nairobi', 'America/Los_Angeles']) {
      const before = new Date()
      const q = await get(zone)
      expect(q.timeZone).toBe(zone)
      expect([zonedNow(before, zone).date, zonedNow(new Date(), zone).date]).toContain(q.today)
    }
    expect(
      (
        await contexts.member.request.patch('/api/account', { headers: origin, data: { timeZone: 'Africa/Nairobi' } })
      ).ok(),
    ).toBe(true)
    expect((await get('America/Los_Angeles')).timeZone).toBe('Africa/Nairobi')
    expect((await fetch(queueUrl('Invalid/Zone'), { headers })).status).toBe(400)
    await fetch(`${origin.origin}/api/auth/logout`, { method: 'POST', headers })
  } finally {
    await contexts.member.request.patch('/api/account', { headers: origin, data: { timeZone: null } })
    await native.dispose()
  }
})

test('failed new-account request cannot retain the previous account queue; demotion clears it too', async () => {
  const context = await browserRef.newContext()
  expect((await context.request.post('/api/auth/login', { data: ADMIN, headers: origin })).ok()).toBe(true)
  const page = await context.newPage()
  try {
    await page.goto('/')
    await expect(section(page, 'needs-you')).toBeVisible()
    const previousQueue = await (await context.request.get('/api/me/queue')).json()
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: /^Account menu/ }).click()
    await page.getByRole('menuitem', { name: 'Sign out' }).click()
    await expect(page).toHaveURL(/\/auth\/login/)
    await page.route('**/api/me/queue', (r) => r.fulfill({ status: 500, json: { message: 'Unavailable' } }))
    await page.getByLabel('Email').fill(PEOPLE.member.email)
    await page.getByLabel('Password', { exact: true }).fill(PEOPLE.member.password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.locator('[data-home-state="failed"]')).toBeVisible()
    await expect(page.locator('[data-queue]')).toHaveCount(0)
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    // A stale answer for the previous identity is also refused, even if its HTTP request succeeded.
    await page.route('**/api/me/queue', (r) => r.fulfill({ json: previousQueue }))
    const refreshedSession = page.waitForResponse((r) => r.url().includes('/api/_auth/session') && r.ok())
    await page.locator('[data-home-state="failed"]').getByRole('button', { name: 'Try again' }).click()
    await refreshedSession
    await expect(page.locator('[data-home-state="failed"]')).toBeVisible()
    await expect(page.locator('[data-queue]')).toHaveCount(0)
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await page.locator('[data-home-state="failed"]').getByRole('button', { name: 'Try again' }).click()
    await expect(section(page, 'needs-you')).toHaveAttribute('data-queue-state', 'ready')
    const admin = await browserRef.newContext()
    try {
      expect((await admin.request.post('/api/auth/login', { data: ADMIN, headers: origin })).ok()).toBe(true)
      expect(
        (await admin.request.patch(`/api/users/${ids.member}`, { data: { role: 'external' }, headers: origin })).ok(),
      ).toBe(true)
      // Trigger a browser-side queue refresh rather than a full reload. A read from the bell refreshes Home.
      await page.getByRole('button', { name: /^Notifications/ }).click()
      const clear = page.getByRole('button', { name: 'Mark all as read' })
      await clear.click()
      await expect(page.locator('[data-queue]')).toHaveCount(0)
      await expect(page.getByRole('dialog', { name: 'Notifications' })).toContainText(
        'Replies and updates on your tickets and chats',
      )
      await page.getByRole('dialog', { name: 'Notifications' }).getByRole('button', { name: 'Close' }).click()
      await expect(page.getByRole('heading', { name: 'Your tickets' })).toBeVisible()
    } finally {
      await admin.request.patch(`/api/users/${ids.member}`, { data: { role: 'member' }, headers: origin })
      await admin.close()
    }
  } finally {
    await context.close()
  }
})
