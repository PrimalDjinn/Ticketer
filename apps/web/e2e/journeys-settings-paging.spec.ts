import { expect, test, type APIRequestContext, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { journey, roleContexts, sidebar, type Role } from './helpers'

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
  const ticket = await request.post('/api/tickets', {
    multipart: { title: `Checkout is failing ${Date.now()}`, info: 'Card payments fail.' },
    headers: origin,
  })
  expect(ticket.ok()).toBe(true)
  const subjectId = ((await ticket.json()) as { id: number }).id
  const created = await request.post('/api/pages', {
    data: { subjectType: 'ticket', subjectId, severity: 'urgent', reason: 'e2e' },
    headers: origin,
  })
  expect(created.ok(), `page: ${created.status()} ${await created.text()}`).toBe(true)
  return ((await created.json()) as { id: string }).id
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

test('phones: Paging and Settings fit, with 44 px actions', async () => {
  const tall = async (l: Locator) => {
    const box = await l.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.height).toBeGreaterThanOrEqual(44)
  }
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
