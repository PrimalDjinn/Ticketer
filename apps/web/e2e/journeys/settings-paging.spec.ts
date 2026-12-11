import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test'
import { journey, roleContexts, sidebar, type Role } from '../helpers'

/**
 * Package 2 of the UX overhaul (design/ux/decisions.md): Settings regrouped with honest states, alert channels and
 * paging settings in Settings, /paging, the redirects from the old Monitoring tabs (links already sent in messages),
 * Who can sign up in Settings, and the Account section index. Every role; click-count targets for the journeys.
 */
test.describe.configure({ mode: 'serial' })

let contexts: Record<Role, BrowserContext>
let guest: BrowserContext
const pages = {} as Record<Role, Page>
let origin = { origin: '' }
let pageId = ''

test.beforeAll(async ({ browser, baseURL }) => {
  contexts = await roleContexts(browser)
  origin = { origin: new URL(baseURL!).origin }
  pageId = await openPage(contexts.admin.request)
  // A guest with a session of their own: they started a chat.
  guest = await browser.newContext()
  const chat = await guest.request.post('/api/conversations', {
    multipart: { subject: 'Hello', body: 'Anyone there?' },
    headers: origin,
  })
  expect(chat.ok(), `guest chat: ${chat.status()}`).toBe(true)
  for (const role of Object.keys(contexts) as Role[]) pages[role] = await contexts[role].newPage()
})

test.afterAll(async () => {
  for (const context of Object.values(contexts ?? {})) await context.close()
  await guest?.close()
})

/** Opens a page about a new ticket (a ticket has one open page at a time). */
async function openPage(request: APIRequestContext) {
  return (await openPageAbout(request)).id
}
let titles = 0
async function openPageAbout(request: APIRequestContext, severity: 'urgent' | 'critical' = 'urgent') {
  const title = `Checkout is failing ${Date.now()}-${++titles}`
  const ticket = await request.post('/api/tickets', {
    multipart: { title, info: 'Card payments fail.' },
    headers: origin,
  })
  expect(ticket.ok()).toBe(true)
  const subjectId = ((await ticket.json()) as { id: number }).id
  const created = await request.post('/api/pages', {
    data: { subjectType: 'ticket', subjectId, severity, reason: 'e2e' },
    headers: origin,
  })
  expect(created.ok(), `page: ${created.status()} ${await created.text()}`).toBe(true)
  return { id: ((await created.json()) as { id: string }).id, title }
}

async function unacknowledged(request: APIRequestContext) {
  return ((await (await request.get('/api/me/operations')).json()) as { pages: number }).pages
}

const row = (page: Page, label: string) =>
  page.locator('li[data-settings-state]', { has: page.getByText(label, { exact: true }) })
const attention = (page: Page) => page.getByRole('region', { name: /^Needs attention/ })

test('journey: change an alert channel in 2 clicks (Settings → Alert channels)', async () => {
  const j = journey(pages.admin)
  await j.page.goto('/')
  await j.click(sidebar(j.page, 'Administration').getByRole('link', { name: 'Settings' }))
  await j.click(
    j.page.getByRole('navigation', { name: 'Settings', exact: true }).getByRole('link', { name: 'Alert channels' }),
  )
  await expect(j.page).toHaveURL(/\/settings\/alert-channels$/)
  await expect(j.page.getByRole('heading', { name: 'Alert channels', level: 1 })).toBeVisible()
  await expect(j.page.getByRole('button', { name: 'Add channel' }).first()).toBeVisible()
  expect(j.clicks).toBe(2)
})

test('journey: acknowledge a page in 2 clicks (Paging → Acknowledge); the badge counts only unacknowledged pages', async () => {
  const admin = contexts.admin.request
  const before = await unacknowledged(admin)
  const id = await openPage(admin)
  expect(await unacknowledged(admin)).toBe(before + 1)
  const j = journey(pages.admin)
  await j.page.goto('/')
  const paging = sidebar(j.page, 'Operations').getByRole('link', { name: /^Paging/ })
  await expect(paging.getByLabel(`${before + 1} unacknowledged page${before + 1 === 1 ? '' : 's'}`)).toBeVisible()
  await j.click(paging)
  await expect(j.page).toHaveURL(/\/paging$/)
  await j.click(j.page.getByRole('button', { name: 'Acknowledge' }).first())
  await expect.poll(() => unacknowledged(admin)).toBe(before)
  expect(j.clicks).toBe(2)
  // Acknowledged pages are still listed, but not counted.
  const states = ((await (await admin.get('/api/pages')).json()) as { id: string; state: string }[]).filter(
    (p) => p.state === 'acknowledged',
  )
  expect(states.length).toBeGreaterThanOrEqual(1)
  // The badge follows (realtime, debounced): gone at zero.
  if (before) await expect(paging.getByLabel(`${before} unacknowledged page${before === 1 ? '' : 's'}`)).toBeVisible()
  else await expect(paging.getByLabel(/unacknowledged page/)).toHaveCount(0)
  expect(id).toBeTruthy()
})

test('old Monitoring links land in the right place for each role', async () => {
  const cases = (admin: boolean) =>
    [
      [`/monitoring?tab=pages&page=${pageId}`, new RegExp(`/paging\\?page=${pageId}$`)],
      ['/monitoring?tab=channels', admin ? /\/settings\/alert-channels$/ : /\/paging#channels$/],
      ['/monitoring?tab=paging', admin ? /\/settings\/paging$/ : /\/paging$/],
    ] as const
  for (const role of ['admin', 'member', 'viewer'] as const) {
    const page = pages[role]
    for (const [from, to] of cases(role === 'admin')) {
      await page.goto(from)
      await expect(page, `${role}: ${from}`).toHaveURL(to)
    }
    // One page's timeline opens from the old link.
    await page.goto(`/monitoring?tab=pages&page=${pageId}`)
    await expect(page.getByRole('dialog', { name: 'Page timeline' })).toBeVisible()
    await page.keyboard.press('Escape')
    if (role !== 'admin') {
      await page.goto('/monitoring?tab=channels')
      await expect(page.locator('#channels')).toBeInViewport()
    }
  }
  // People outside the team go home; guests are asked to sign in.
  for (const [from] of cases(false)) {
    await pages.external.goto(from)
    await expect(pages.external).toHaveURL(/\/$/)
    const guestPage = await guest.newPage()
    await guestPage.goto(from)
    await expect(guestPage).toHaveURL(/\/auth\/login/)
    await guestPage.close()
  }
})

test('the server answers old links with real redirects: permanent for Paging, temporary where it depends on the role', async () => {
  const status = async (request: APIRequestContext, path: string) => {
    const r = await request.get(path, { maxRedirects: 0 })
    return [
      r.status(),
      new URL(r.headers().location ?? '/', 'http://x').pathname +
        new URL(r.headers().location ?? '/', 'http://x').search +
        new URL(r.headers().location ?? '/', 'http://x').hash,
    ]
  }
  expect(await status(contexts.admin.request, `/monitoring?tab=pages&page=${pageId}`)).toEqual([
    301,
    `/paging?page=${pageId}`,
  ])
  expect(await status(contexts.member.request, `/monitoring?tab=pages&page=${pageId}`)).toEqual([
    301,
    `/paging?page=${pageId}`,
  ])
  expect(await status(contexts.admin.request, '/monitoring?tab=channels')).toEqual([302, '/settings/alert-channels'])
  expect(await status(contexts.member.request, '/monitoring?tab=channels')).toEqual([302, '/paging#channels'])
  expect(await status(contexts.admin.request, '/monitoring?tab=paging')).toEqual([302, '/settings/paging'])
  expect(await status(contexts.viewer.request, '/monitoring?tab=paging')).toEqual([302, '/paging'])
  // The role-dependent ones are never stored, by the browser or a shared cache.
  for (const [request, path] of [
    [contexts.admin.request, '/monitoring?tab=channels'],
    [contexts.member.request, '/monitoring?tab=paging'],
  ] as const) {
    const r = await request.get(path, { maxRedirects: 0 })
    expect(r.headers()['cache-control'], path).toBe('private, no-store')
  }
})

test('pages and alert channels stay the team’s: API, pages and first HTML', async () => {
  for (const [who, request] of [
    ['external', contexts.external.request],
    ['guest', guest.request],
  ] as const) {
    for (const path of ['/api/pages', '/api/alert-channels', '/api/me/operations']) {
      expect([401, 403, 404], `${who} ${path}`).toContain((await request.get(path)).status())
    }
    const html = await (await request.get('/paging', { maxRedirects: 0 })).text()
    expect(html.includes('Where alerts go'), `${who} /paging`).toBe(false)
  }
  await pages.external.goto('/paging')
  await expect(pages.external).toHaveURL(/\/$/)
  await pages.external.goto('/settings/alert-channels')
  await expect(pages.external).toHaveURL(/\/$/)
  // Members and viewers can't reach Settings, but see where alerts go, read-only.
  for (const role of ['member', 'viewer'] as const) {
    const page = pages[role]
    await page.goto('/settings/alert-channels')
    await expect(page).toHaveURL(/\/$/)
    await page.goto('/paging')
    await expect(page.getByRole('heading', { name: 'Where alerts go' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add channel' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Change alert channels' })).toHaveCount(0)
  }
  await pages.admin.goto('/paging')
  await expect(pages.admin.getByRole('link', { name: 'Change alert channels' })).toBeVisible()
})

test('Settings overview: needs attention vs optional vs unknown, honestly', async () => {
  const page = pages.admin
  await page.goto('/settings')
  // Email isn't set up on the e2e server: invitations and resets need it.
  await expect(row(page, 'Email')).toHaveAttribute('data-settings-state', 'attention')
  await expect(attention(page).getByText('Email', { exact: true })).toBeVisible()
  // Ordinary choices aren't problems.
  await expect(row(page, 'Push notifications')).toHaveAttribute('data-settings-state', 'optional')
  await expect(row(page, 'Bot protection')).toHaveAttribute('data-settings-state', 'optional')
  await expect(row(page, 'Sign-in')).toHaveAttribute('data-settings-state', 'ok')
  for (const label of ['Sign-in', 'Push notifications', 'Bot protection', 'Webhooks', 'AI'])
    await expect(attention(page).getByText(label, { exact: true })).toHaveCount(0)
  // A section whose state can't be loaded says so, and a failing alert channel needs attention.
  await page.route('**/api/settings/captcha', (r) => r.fulfill({ status: 500, body: '{}' }))
  await page.route('**/api/alert-channels', (r) =>
    r.fulfill({
      json: [
        {
          id: 99,
          name: 'Ops Slack',
          type: 'slack',
          enabled: true,
          tickets: 'off',
          contentLevel: 'minimal',
          target: 'hooks.slack.com',
          lastSentAt: null,
          lastError: 'HTTP 500',
          failing: true,
        },
      ],
    }),
  )
  await page.reload()
  await expect(row(page, 'Bot protection')).toHaveAttribute('data-settings-state', 'unknown')
  await expect(row(page, 'Bot protection')).toContainText('Status unknown')
  await expect(row(page, 'Alert channels')).toHaveAttribute('data-settings-state', 'attention')
  await expect(attention(page).getByText('Alert channels', { exact: true })).toBeVisible()
  await page.unrouteAll()
  // Self-hosted: no Plan.
  await expect(
    page.getByRole('navigation', { name: 'Settings', exact: true }).getByRole('link', { name: 'Plan' }),
  ).toHaveCount(0)
})

test('Settings: one menu in eight groups, and a search that knows other words', async () => {
  const page = pages.admin
  await page.goto('/settings')
  const menu = page.getByRole('navigation', { name: 'Settings', exact: true })
  for (const label of ['Alert channels', 'Paging settings', 'Who can sign up', 'Launch links', 'API access', 'GitHub'])
    await expect(menu.getByRole('link', { name: label })).toBeVisible()
  const search = page.getByRole('textbox', { name: 'Find a setting' })
  for (const [term, label] of [
    ['slack', 'Alert channels'],
    ['smtp', 'Email'],
    ['2fa', 'Sign-in'],
    ['heartbeat', 'Paging settings'],
  ] as const) {
    await search.fill(term)
    await expect.poll(() => page.locator('li[data-settings-state]').count(), { message: term }).toBeGreaterThan(0)
    await expect(row(page, label)).toBeVisible()
  }
  await search.fill('nothing-matches-this')
  await expect(page.getByText('No setting matches')).toBeVisible()
})

test('Who can sign up lives in Settings; People shows it and goes there', async () => {
  const page = pages.admin
  await page.goto('/users')
  await page.getByRole('link', { name: /^Sign-up: Invitation only/ }).click()
  await expect(page).toHaveURL(/\/settings\/sign-up$/)
  await page.getByRole('radio', { name: /Anyone, as external/ }).check()
  await expect
    .poll(async () => ((await (await contexts.admin.request.get('/api/settings')).json()) as { signup: string }).signup)
    .toBe('external')
  await page.getByRole('radio', { name: /Invitation only/ }).check()
  await expect
    .poll(async () => ((await (await contexts.admin.request.get('/api/settings')).json()) as { signup: string }).signup)
    .toBe('invite')
})

test('journey: set up personal paging in 2 clicks (account menu → Personal paging)', async () => {
  const j = journey(pages.member)
  await j.page.goto('/')
  await j.click(j.page.getByRole('button', { name: /^Account menu/ }))
  await j.click(j.page.getByRole('menuitem', { name: 'Personal paging' }))
  await expect(j.page).toHaveURL(/\/account#paging$/)
  await expect(j.page.locator('#paging')).toBeInViewport()
  expect(j.clicks).toBe(2)
  // The page's own index.
  const index = j.page.getByRole('navigation', { name: 'Account sections' })
  await expect.poll(() => index.getByRole('link').count()).toBe(8)
  await index.getByRole('link', { name: 'Signed-in devices' }).click()
  await expect(j.page.locator('#devices')).toBeInViewport()
  // Outside the team: no Paging or Access tokens.
  await pages.external.goto('/account')
  await expect
    .poll(() => pages.external.getByRole('navigation', { name: 'Account sections' }).getByRole('link').count())
    .toBe(6)
})

test('Monitoring is about monitors only', async () => {
  for (const role of ['admin', 'member'] as const) {
    const page = pages[role]
    await page.goto('/monitoring')
    await expect(page.getByRole('tab')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Paging', exact: true }).last()).toBeVisible()
    await expect(page.getByRole('link', { name: 'Alert channels' })).toHaveCount(role === 'admin' ? 1 : 0)
  }
})

/** A touch target on a phone: at least 44 px tall. */
async function tall(l: Locator) {
  const box = await l.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.height).toBeGreaterThanOrEqual(44)
}

test('phones: Paging and Settings fit, with 44 px actions', async () => {
  const page = pages.admin
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/paging')
    await tall(page.getByRole('link', { name: 'Paging settings' }))
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.goto('/settings/alert-channels')
    await expect(page.getByRole('combobox', { name: 'Settings section' })).toBeVisible()
    await tall(page.getByRole('button', { name: 'Add channel' }).first())
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await page.setViewportSize({ width: 1280, height: 720 })
})

// --- After the review of #105 ---------------------------------------------------------------------------------------

/** What a channel's settings hold that only admins may see; none of it may reach the rest of the team. */
const PRIVATE = [
  'oncall-private@example.com',
  '-1009876543210',
  '254711222333',
  'private-bot-token',
  'private-access-token',
  'private-hook-path',
  'private-token-value',
]
type ChannelSeen = { name: string; target: string | null; lastError: string | null; failing: boolean }

test('alert channels: the rest of the team sees names and whether they work, never where they go or why they failed', async ({
  baseURL,
}) => {
  const admin = contexts.admin.request
  // Only the Telegram channel takes tickets (for its content select on phones, below); it's deleted before any ticket
  // could reach it, so nothing is sent anywhere.
  const add = async (name: string, config: Record<string, unknown>) => {
    const tickets = config.type === 'telegram' ? 'emergency' : 'off'
    const r = await admin.post('/api/alert-channels', { data: { name, tickets, config }, headers: origin })
    expect(r.ok(), `${name}: ${r.status()} ${await r.text()}`).toBe(true)
    return ((await r.json()) as { channel: { id: number } }).channel.id
  }
  await add('On-call email', { type: 'email', to: ['oncall-private@example.com'] })
  await add('Ops Telegram', { type: 'telegram', botToken: '123456:private-bot-token-abcdef', chatId: '-1009876543210' })
  await add('Ops WhatsApp', {
    type: 'whatsapp',
    phoneNumberId: '1234567',
    accessToken: 'private-access-token-123',
    to: ['+254711222333'],
  })
  // A webhook whose receiver answers with an error that echoes the request.
  const hook = await add('Ops webhook', {
    type: 'webhook',
    url: `${baseURL}/api/e2e-missing/private-hook-path?token=private-token-value`,
  })
  const tested = await admin.post(`/api/alert-channels/${hook}/test`, { data: { kind: 'monitor' }, headers: origin })
  expect(tested.ok()).toBe(false)

  for (const role of ['member', 'viewer'] as const) {
    const answer = await (await contexts[role].request.get('/api/alert-channels')).text()
    for (const secret of PRIVATE) expect(answer.includes(secret), `${role} API: ${secret}`).toBe(false)
    const list = JSON.parse(answer) as ChannelSeen[]
    expect(list.length).toBe(4)
    expect(list.every((c) => c.target === null && c.lastError === null)).toBe(true)
    expect(list.find((c) => c.name === 'Ops webhook')?.failing).toBe(true)
    // The first HTML (with its data) and the page in the browser.
    const html = await (await contexts[role].request.get('/paging')).text()
    for (const secret of PRIVATE) expect(html.includes(secret), `${role} HTML: ${secret}`).toBe(false)
    const page = pages[role]
    await page.goto('/paging')
    await expect(page.locator('[data-channel]', { hasText: 'Ops webhook' })).toContainText(
      'The last delivery failed. An admin can see why.',
    )
    const text = await page.locator('body').innerText()
    for (const secret of PRIVATE) expect(text.includes(secret), `${role} page: ${secret}`).toBe(false)
  }

  // Admins see where each goes, and why the last delivery failed: short, without the address or the answer's details.
  const full = (await (await admin.get('/api/alert-channels')).json()) as ChannelSeen[]
  expect(full.find((c) => c.name === 'On-call email')?.target).toBe('oncall-private@example.com')
  const failed = full.find((c) => c.name === 'Ops webhook')!
  expect(failed.lastError).toBeTruthy()
  expect(failed.lastError!.length).toBeLessThanOrEqual(160)
  for (const secret of ['private-hook-path', 'private-token-value', 'e2e-missing'])
    expect(failed.lastError!.includes(secret), secret).toBe(false)
})

test('alert channels on phones: 44 px controls; deleting says what stops, and Cancel keeps the channel', async () => {
  const page = pages.admin
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/settings/alert-channels')
  const item = page.locator('[data-channel]', { hasText: 'Ops Telegram' })
  await tall(item.getByRole('combobox', { name: 'Tickets Ops Telegram gets' }))
  await tall(item.getByRole('combobox', { name: 'How much of a ticket Ops Telegram gets' }))
  await tall(item.getByRole('button', { name: 'Send test' }))
  const remove = item.getByRole('button', { name: 'Delete Ops Telegram…' })
  await tall(remove)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await remove.click()
  const dialog = page.getByRole('dialog', { name: 'Delete alert channel?' })
  await expect(dialog).toContainText('monitor alerts')
  await expect(dialog).toContainText('urgent-ticket alerts')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(item).toBeVisible()

  await remove.click()
  await page
    .getByRole('dialog', { name: 'Delete alert channel?' })
    .getByRole('button', { name: 'Delete channel' })
    .click()
  await expect(item).toHaveCount(0)
  const left = (await (await contexts.admin.request.get('/api/alert-channels')).json()) as ChannelSeen[]
  expect(left.map((c) => c.name)).not.toContain('Ops Telegram')
  await page.setViewportSize({ width: 1280, height: 720 })
})

test('Settings overview: loading isn’t unknown; SSO, the Telegram bot, channels all off and webhooks say what they are', async () => {
  const page = pages.admin
  const state = (label: string) => row(page, label)

  // Loading: a skeleton until the answer, never "Status unknown"; Needs attention waits for every answer.
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/settings/captcha', async (r) => {
    await gate
    await r.continue()
  })
  await page.goto('/settings')
  await expect(state('Bot protection')).toHaveAttribute('data-settings-state', 'loading')
  await expect(state('Bot protection')).not.toContainText('Status unknown')
  await expect(attention(page)).toHaveCount(0)
  release()
  await expect(state('Bot protection')).toHaveAttribute('data-settings-state', 'optional')
  await expect(attention(page)).toBeVisible()
  await page.unrouteAll({ behavior: 'ignoreErrors' })

  // Two-factor can't be read: sign-in's state is unknown, not "optional".
  await page.route('**/api/settings/two-factor', (r) => r.fulfill({ status: 500, json: {} }))
  await page.reload()
  await expect(state('Sign-in')).toHaveAttribute('data-settings-state', 'unknown')
  await page.unrouteAll({ behavior: 'ignoreErrors' })

  // Single sign-on switched on but misconfigured.
  await page.route('**/api/settings/oidc', (r) =>
    r.fulfill({
      json: {
        enabled: { value: true },
        name: { value: 'Acme SSO' },
        only: { value: false },
        active: false,
        problem: 'Set the client ID',
        passwordOverride: false,
      },
    }),
  )
  // The Telegram bot's token can't be read.
  await page.route('**/api/settings/paging', async (r) => {
    const response = await r.fetch()
    const json = await response.json()
    json.telegram = { ...json.telegram, problem: 'The stored token can’t be read. Connect the bot again.' }
    await r.fulfill({ response, json })
  })
  // Every alert channel switched off; a webhook an admin switched off after it had failed.
  const channel = { type: 'slack', tickets: 'off', contentLevel: 'minimal', target: null, lastSentAt: null }
  await page.route('**/api/alert-channels', (r) =>
    r.fulfill({
      json: [
        { ...channel, id: 1, name: 'Ops Slack', enabled: false, lastError: 'HTTP 500', failing: true },
        { ...channel, id: 2, name: 'Status Slack', enabled: false, lastError: null, failing: false },
      ],
    }),
  )
  await page.route('**/api/settings/webhooks', (r) =>
    r.fulfill({ json: { webhooks: [{ enabled: false, failingSince: '2026-01-01T00:00:00Z', disabledReason: null }] } }),
  )
  await page.reload()
  await expect(state('Sign-in')).toHaveAttribute('data-settings-state', 'attention')
  await expect(state('Sign-in')).toContainText('Set the client ID')
  await expect(state('Paging settings')).toHaveAttribute('data-settings-state', 'attention')
  await expect(state('Paging settings')).toContainText('Telegram bot')
  await expect(state('Alert channels')).toHaveAttribute('data-settings-state', 'optional')
  await expect(state('Alert channels')).toContainText('All off')
  await expect(state('Webhooks')).toHaveAttribute('data-settings-state', 'optional')
  await expect(state('Webhooks')).toContainText('All off')
  for (const label of ['Sign-in', 'Paging settings'])
    await expect(attention(page).getByText(label, { exact: true })).toBeVisible()
  for (const label of ['Alert channels', 'Webhooks'])
    await expect(attention(page).getByText(label, { exact: true })).toHaveCount(0)

  // Tenzi switching a failing webhook off does need attention.
  await page.unroute('**/api/settings/webhooks')
  await page.route('**/api/settings/webhooks', (r) =>
    r.fulfill({
      json: {
        webhooks: [
          { enabled: false, failingSince: '2026-01-01T00:00:00Z', disabledReason: 'Every delivery failed for 3 days' },
        ],
      },
    }),
  )
  await page.reload()
  await expect(state('Webhooks')).toHaveAttribute('data-settings-state', 'attention')
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('Paging: a failed load says so (not “no pages”), Try again recovers, and a failed refresh keeps the list with a note', async () => {
  const page = pages.member
  let fail = true
  const failing = async (r: Route) =>
    fail && r.request().method() === 'GET' ? r.fulfill({ status: 500, json: { message: 'boom' } }) : r.continue()
  await page.route(/\/api\/pages\?/, failing)
  await page.route('**/api/alert-channels', failing)
  // Arrive in the browser, so the lists load there (a first load is on the server).
  await page.goto('/')
  await sidebar(page, 'Operations')
    .getByRole('link', { name: /^Paging/ })
    .click()
  await expect(page).toHaveURL(/\/paging$/)
  const pagesFailed = page.locator('[data-pages-state="failed"]')
  await expect(pagesFailed).toContainText('Pages couldn’t be loaded')
  await expect(page.locator('[data-channels-state="failed"]')).toContainText('Alert channels couldn’t be loaded')
  await expect(
    page.getByText(/No pages yet|Nothing is waiting|Nothing needs anyone|No alert channels yet/),
  ).toHaveCount(0)

  fail = false
  await pagesFailed.getByRole('button', { name: 'Try again' }).click()
  await expect(pagesFailed).toHaveCount(0)
  await page.locator('[data-channels-state="failed"]').getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('[data-channel]').first()).toBeVisible()
  const shown = await page.locator('[data-page-row]').count()
  expect(shown).toBeGreaterThan(0)

  // A refresh (here, after a new page) fails: the pages stay, marked as maybe out of date.
  fail = true
  await openPage(contexts.admin.request)
  const stale = page.locator('[data-pages-state="stale"]')
  await expect(stale).toContainText('This list may be out of date')
  expect(await page.locator('[data-page-row]').count()).toBe(shown)
  fail = false
  await stale.getByRole('button', { name: 'Try again' }).click()
  await expect(stale).toHaveCount(0)
  await expect.poll(() => page.locator('[data-page-row]').count()).toBe(shown + 1)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('Paging timelines follow the address: a link opens one, Back closes it, and the newest choice wins', async () => {
  const page = pages.admin
  const a = await openPageAbout(contexts.admin.request)
  const b = await openPageAbout(contexts.admin.request)
  const dialog = page.getByRole('dialog', { name: 'Page timeline' })
  const rowOf = (title: string) => page.locator('[data-page-row]', { hasText: title })

  // A link straight to one; closing it takes it out of the address.
  await page.goto(`/paging?page=${a.id}`)
  await expect(dialog).toContainText(a.title)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\/paging$/)

  // Opening one adds it to the history: Back closes it, Forward opens it again.
  await rowOf(b.title).getByRole('button', { name: 'Timeline' }).click()
  await expect(page).toHaveURL(new RegExp(`/paging\\?page=${b.id}$`))
  await expect(dialog).toContainText(b.title)
  await page.goBack()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\/paging$/)
  await page.goForward()
  await expect(dialog).toContainText(b.title)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  // A second link while Paging is open (the address changes in the app, without loading the page again).
  for (const p of [a, b]) {
    await page.evaluate((id) => {
      history.pushState(history.state, '', `?page=${id}`)
      window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
    }, p.id)
    await expect(dialog).toContainText(p.title)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\/paging$/)

  // A slow answer for an earlier choice doesn't replace a newer one.
  await page.route(`**/api/pages/${a.id}`, async (r) => {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await r.continue().catch(() => {})
  })
  await rowOf(a.title).getByRole('button', { name: 'Timeline' }).click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/paging$/)
  await rowOf(b.title).getByRole('button', { name: 'Timeline' }).click()
  await expect(dialog).toContainText(b.title)
  await page.waitForTimeout(2500)
  await expect(dialog).toContainText(b.title)
  await expect(dialog).not.toContainText(a.title)
  await page.keyboard.press('Escape')
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('Paging shows what needs acknowledging first, critical first; the other views are a choice away', async () => {
  const admin = contexts.admin.request
  const critical = await openPageAbout(admin, 'critical')
  const newer = await openPageAbout(admin)
  const waiting = (await (await admin.get('/api/pages?state=waiting')).json()) as {
    id: string
    state: string
    severity: string
  }[]
  expect(waiting.every((p) => p.state === 'open' || p.state === 'held')).toBe(true)
  expect(waiting[0]!.severity).toBe('critical')
  expect(waiting.findIndex((p) => p.id === critical.id)).toBeLessThan(waiting.findIndex((p) => p.id === newer.id))

  const page = pages.admin
  await page.goto('/paging')
  const view = page.getByRole('combobox', { name: 'Which pages' })
  await expect(view).toContainText('Needs acknowledgement')
  const first = page.locator('[data-page-row]').first()
  await expect(first).toContainText(critical.title)
  // Acknowledged, it leaves this view; Not resolved still has it.
  await first.getByRole('button', { name: 'Acknowledge' }).click()
  await expect(page.locator('[data-page-row]', { hasText: critical.title })).toHaveCount(0)
  await view.click()
  await page.getByRole('option', { name: 'Not resolved' }).click()
  await expect(page.locator('[data-page-row]', { hasText: critical.title })).toContainText('Acknowledged')
})

test('phones: the Account section menu stays in reach, 44 px, between distant sections', async () => {
  const page = pages.member
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/account#paging')
  await expect(page.locator('#paging')).toBeInViewport()
  const menu = page.getByRole('combobox', { name: 'Go to a section' })
  await expect(menu).toBeInViewport()
  await tall(menu)
  // It names the section in the address, icon included (the server can't see the anchor; hydration mustn't keep its
  // Profile icon).
  await expect(menu).toContainText('Paging')
  await expect(menu.locator('[class*="siren"]')).toHaveCount(1)
  await expect(menu.locator('[class*="lucide:user"], [class*="lucide-user"]')).toHaveCount(0)
  for (const [label, id] of [
    ['Delete account', '#delete'],
    ['Profile', '#profile'],
    ['Signed-in devices', '#devices'],
  ] as const) {
    await menu.click()
    await page.getByRole('option', { name: label }).click()
    await expect(page.locator(id), label).toBeInViewport()
    await expect(menu, label).toBeInViewport()
  }
  await page.setViewportSize({ width: 1280, height: 720 })
})
