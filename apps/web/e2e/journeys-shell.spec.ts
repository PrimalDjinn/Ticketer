import { expect, test, type APIRequestContext, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { PEOPLE, journey, openPalette, roleContexts, sidebar, type Role } from './helpers'

/**
 * Package 1 of the UX overhaul (design/ux/decisions.md): the shell, names and entry points, for every role, with the
 * journeys' click-count targets, and the fixes from the review of PR #104. Runs after support-journey.spec.ts, which
 * creates the admin.
 */
test.describe.configure({ mode: 'serial' })

let contexts: Record<Role, BrowserContext>
let guest: BrowserContext
const pages = {} as Record<Role, Page>
let ticketPath = ''
let ticketId = 0
let origin = { origin: '' }
/** Seven projects: Website sorts last, so it's outside the first six the sidebar shows. */
const PROJECTS: [string, string][] = [
  ['Analytics', 'ANL'],
  ['Billing', 'BILL'],
  ['Infrastructure', 'OPS'],
  ['Marketing site', 'MKT'],
  ['Mobile app', 'APP'],
  ['Payments', 'PAY'],
  ['Website', 'WEB'],
]

/** The team's content and places, as the palette would show them. */
const TEAM_ONLY =
  /Cannot sign in|WEB-\d|Fix the checkout|Alert channels|Due-date reminders|Settings|Monitoring|Paging|Chats/

/** Words that only the team's shell renders: its places, the operations badges and their data. */
const TEAM_MARKERS = [
  'href="/monitoring',
  'href="/conversations',
  'href="/users"',
  'href="/settings',
  'href="/my-tasks',
  'Status page',
  'Alert channels',
  'unacknowledged page',
  // The team's content: a project name and a private ticket's title.
  'Infrastructure',
  'Cannot sign in',
]

test.beforeAll(async ({ browser, baseURL }) => {
  contexts = await roleContexts(browser, baseURL!)
  origin = { origin: new URL(baseURL!).origin }
  const admin = contexts.admin.request
  for (const [name, key] of PROJECTS) await admin.post('/api/projects', { data: { name, key }, headers: origin })
  const task = await admin.post('/api/projects/WEB/tasks', {
    data: { title: 'Fix the checkout button' },
    headers: origin,
  })
  expect(task.ok()).toBe(true)
  const ticket = await admin.post('/api/tickets', {
    multipart: { title: 'Cannot sign in', info: 'The page says my password is wrong.' },
    headers: origin,
  })
  expect(ticket.ok()).toBe(true)
  ticketId = ((await ticket.json()) as { id: number }).id
  ticketPath = `/tickets/${ticketId}`
  // A guest with a session of their own: they started a chat.
  guest = await browser.newContext()
  const chat = await guest.request.post('/api/conversations', {
    multipart: { subject: 'Hello', body: 'Is anyone there?' },
    headers: origin,
  })
  expect(chat.ok(), `guest chat: ${chat.status()}`).toBe(true)
  for (const role of Object.keys(contexts) as Role[]) pages[role] = await contexts[role].newPage()
})

test.afterAll(async () => {
  for (const context of Object.values(contexts ?? {})) await context.close()
  await guest?.close()
})

async function names(page: Page, menu: Parameters<typeof sidebar>[1]) {
  return (await sidebar(page, menu).getByRole('link').allInnerTexts()).map((t) => t.split('\n')[0]!.trim())
}

async function projectNames(request: APIRequestContext) {
  const list = (await (await request.get('/api/projects')).json()) as { name: string; archivedAt: string | null }[]
  return list
    .filter((p) => !p.archivedAt)
    .map((p) => p.name)
    .sort((a, b) => a.localeCompare(b))
}

test('the team sidebar: queues first, then Operations, then Projects; admin pages in the footer', async () => {
  const page = pages.admin
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible()
  await expect.poll(() => names(page, 'Main')).toEqual(['Home', 'Chats', 'Tickets', 'My tasks'])
  await expect.poll(() => names(page, 'Operations')).toEqual(['Monitoring', 'Paging', 'Status page'])
  const all = await projectNames(contexts.admin.request)
  await expect.poll(() => names(page, 'Projects')).toEqual([...all.slice(0, 6), `All projects (${all.length})`])
  await expect.poll(() => names(page, 'Administration')).toEqual(['People', 'Settings'])
  // Notifications and New ticket aren't places in the sidebar any more.
  await expect(page.getByRole('link', { name: /^Notifications/ })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'New ticket', exact: true }).and(page.locator('nav *'))).toHaveCount(0)
})

test('members and viewers: no People or Settings; viewers can only create a ticket', async () => {
  for (const role of ['member', 'viewer'] as const) {
    const page = pages[role]
    await page.goto('/')
    await expect.poll(() => names(page, 'Main')).toEqual(['Home', 'Chats', 'Tickets', 'My tasks'])
    await expect.poll(() => names(page, 'Operations')).toEqual(['Monitoring', 'Paging', 'Status page'])
    await expect(sidebar(page, 'Administration')).toHaveCount(0)
    await page.getByRole('button', { name: 'New', exact: true }).click()
    const menu = page.getByRole('menu')
    await expect(menu.getByRole('menuitem', { name: 'Ticket' })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Task' })).toHaveCount(role === 'member' ? 1 : 0)
    await expect(menu.getByRole('menuitem', { name: 'Monitor' })).toHaveCount(0)
    await expect(menu.getByRole('menuitem', { name: 'Invite people' })).toHaveCount(0)
    await page.keyboard.press('Escape')
  }
})

test('admins can create everything from New', async () => {
  const page = pages.admin
  await page.goto('/')
  await page.getByRole('button', { name: 'New', exact: true }).click()
  const menu = page.getByRole('menu')
  for (const item of ['Ticket', 'Task', 'Project', 'Monitor', 'Invite people'])
    await expect(menu.getByRole('menuitem', { name: item })).toBeVisible()
  // Invite people opens the invitation form on People.
  await menu.getByRole('menuitem', { name: 'Invite people' }).click()
  await expect(page).toHaveURL(/\/users$/)
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('the palette: New task under Create, Notifications under Go to', async () => {
  const page = pages.member
  await page.goto('/')
  const palette = await openPalette(page)
  const create = palette.getByRole('group', { name: 'Create' })
  await expect(create.getByRole('option', { name: /^New task/ })).toBeVisible()
  await expect(create.getByRole('option', { name: /^Notifications/ })).toHaveCount(0)
  await expect(
    palette.getByRole('group', { name: 'Go to' }).getByRole('option', { name: /^Notifications/ }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
})

test('people outside the team: Home, My tickets and Status only, and nothing of the team', async () => {
  const page = pages.external
  await page.goto('/')
  await expect.poll(() => names(page, 'Main')).toEqual(['Home', 'My tickets', 'Status'])
  for (const menu of ['Operations', 'Projects', 'Administration'] as const)
    await expect(sidebar(page, menu)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Report an issue' }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /^Direct messages/ })).toHaveCount(0)
  // Their list says what the sidebar says.
  await page.goto('/tickets')
  await expect(page.getByRole('heading', { name: 'My tickets', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Report an issue' }).first()).toBeVisible()
  // The palette offers their places only, and finds none of the team's content or settings.
  await page.goto('/')
  const palette = await openPalette(page)
  await expect(palette.getByRole('option', { name: /^My tickets/ })).toBeVisible()
  for (const hidden of ['Chats', 'Monitoring', 'People', 'Settings', 'Alert channels', 'Personal paging']) {
    await expect(palette.getByRole('option', { name: new RegExp(`^${hidden}`) })).toHaveCount(0)
  }
  for (const term of ['Cannot sign in', 'WEB-1', 'Fix the checkout', 'reminders', 'alert channels', 'slack']) {
    // Wait for the content search to answer before checking what it found.
    const searched = page.waitForResponse((r) => r.url().includes('/api/tickets?') && r.url().includes('q='))
    await palette.getByRole('textbox').fill(term)
    await searched
    await page.waitForTimeout(300)
    // Their own places may match ("Two-factor sign-in" for "sign in"); the team's content and places never.
    const found = await palette.getByRole('option').allInnerTexts()
    expect(
      found.filter((text) => TEAM_ONLY.test(text)),
      `"${term}" finds nothing of the team's`,
    ).toEqual([])
  }
  await page.keyboard.press('Escape')
  // The operations counts are the team's (the server doesn't even say the route exists).
  const response = await contexts.external.request.get('/api/me/operations', { headers: origin })
  expect([403, 404]).toContain(response.status())
})

test('the first HTML and payload for people outside the team carry nothing of the team', async () => {
  for (const [who, context] of [
    ['external', contexts.external],
    ['guest', guest],
  ] as const) {
    for (const path of ['/', '/tickets', '/issues']) {
      const html = await (await context.request.get(path)).text()
      for (const marker of TEAM_MARKERS) expect(html.includes(marker), `${who} ${path} contains ${marker}`).toBe(false)
    }
  }
  // The team's does (the check above can fail).
  const html = await (await contexts.member.request.get('/')).text()
  expect(html.includes('href="/monitoring')).toBe(true)
})

test('guests (with a chat) get the public help page, without the team shell', async () => {
  const page = await guest.newPage()
  await page.goto('/')
  await expect(sidebar(page, 'Main')).toHaveCount(0)
  for (const name of ['Chats', 'Monitoring', 'Paging', 'People', 'Settings'])
    await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0)
  const response = await guest.request.get('/api/me/operations', { headers: origin })
  expect([401, 403, 404]).toContain(response.status())
  await page.close()
})

test("the team's realtime events reach the team, not people outside it", async () => {
  test.setTimeout(90_000)
  // Long polling (the transport behind WebSockets and the event stream): the first call says hello with a client id.
  const hello = async (request: APIRequestContext) => {
    const events = (await (await request.get('/_realtime/poll')).json()) as string[]
    return (JSON.parse(events[0]!) as { body: { clientId: string } }).body.clientId
  }
  const listeners = [
    ['member', contexts.member.request],
    ['external', contexts.external.request],
    ['guest', guest.request],
  ] as const
  const ids = await Promise.all(listeners.map(([, request]) => hello(request)))
  const poll = async (request: APIRequestContext, id: string) =>
    ((await (await request.get(`/_realtime/poll?client=${id}`, { timeout: 40_000 })).json()) as string[]).map(
      (e) => (JSON.parse(e) as { type: string }).type,
    )
  // People outside the team: one long poll (it holds for 25 seconds when nothing comes).
  const outside = Promise.all([poll(listeners[1][1], ids[1]!), poll(listeners[2][1], ids[2]!)])
  // A task change goes to the team's channel.
  await contexts.admin.request.post('/api/projects/WEB/tasks', {
    data: { title: 'Only the team hears about this' },
    headers: origin,
  })
  // The team gets it (maybe after other events from the same change).
  const heard: string[] = []
  for (let i = 0; i < 5 && !heard.includes('task.created'); i++) heard.push(...(await poll(listeners[0][1], ids[0]!)))
  expect(heard).toContain('task.created')
  for (const types of await outside)
    expect(types.filter((t) => /^(task|project|page|conversation)\./.test(t))).toEqual([])
})

test('journey: reach Paging in 1 click (was 2)', async () => {
  for (const role of ['admin', 'member', 'viewer'] as const) {
    const j = journey(pages[role])
    await j.page.goto('/')
    await j.click(sidebar(j.page, 'Operations').getByRole('link', { name: /^Paging/ }))
    await expect(j.page).toHaveURL(/\/monitoring\?tab=pages/)
    await expect(j.page.getByRole('tab', { name: 'Pages', selected: true })).toBeVisible()
    await expect(sidebar(j.page, 'Operations').getByRole('link', { name: /^Paging/ })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(j.clicks).toBe(1)
  }
})

test('Monitoring and Paging follow the URL, both ways, with Back and Forward and old links', async () => {
  const page = pages.admin
  const operations = sidebar(page, 'Operations')
  const monitoringLink = operations.getByRole('link', { name: /^Monitoring/ })
  const pagingLink = operations.getByRole('link', { name: /^Paging/ })
  await page.goto('/')
  await pagingLink.click()
  await expect(page.getByRole('tab', { name: 'Pages', selected: true })).toBeVisible()
  // Sidebar Monitoring from Pages: the Monitors tab, and only Monitoring highlighted.
  await monitoringLink.click()
  await expect(page).toHaveURL(/\/monitoring$/)
  await expect(page.getByRole('tab', { name: 'Monitors', selected: true })).toBeVisible()
  await expect(monitoringLink).toHaveAttribute('aria-current', 'page')
  await expect(pagingLink).not.toHaveAttribute('aria-current', 'page')
  // A tab updates the URL (replacing it), and the sidebar follows.
  await page.getByRole('tab', { name: 'Pages' }).click()
  await expect(page).toHaveURL(/\/monitoring\?tab=pages$/)
  await expect(pagingLink).toHaveAttribute('aria-current', 'page')
  await page.getByRole('tab', { name: 'Alert channels' }).click()
  await expect(page).toHaveURL(/\/monitoring\?tab=channels$/)
  await expect(monitoringLink).toHaveAttribute('aria-current', 'page')
  // Back goes to the page before (the Pages tab, from the sidebar's Paging), not through the tabs; Forward returns.
  await page.goBack()
  await expect(page).toHaveURL(/\/monitoring\?tab=pages$/)
  await expect(page.getByRole('tab', { name: 'Pages', selected: true })).toBeVisible()
  await expect(pagingLink).toHaveAttribute('aria-current', 'page')
  await page.goForward()
  await expect(page).toHaveURL(/\/monitoring\?tab=channels$/)
  await expect(page.getByRole('tab', { name: 'Alert channels', selected: true })).toBeVisible()
  // An unknown tab is Monitors; the admin-only tab isn't for members.
  await page.goto('/monitoring?tab=nonsense')
  await expect(page.getByRole('tab', { name: 'Monitors', selected: true })).toBeVisible()
  await pages.member.goto('/monitoring?tab=paging')
  await expect(pages.member.getByRole('tab', { name: 'Monitors', selected: true })).toBeVisible()
  // Links already sent in messages: one page's timeline.
  const created = await contexts.admin.request.post('/api/pages', {
    data: { subjectType: 'ticket', subjectId: ticketId, severity: 'urgent', reason: 'e2e' },
    headers: origin,
  })
  expect(created.ok(), `create page: ${created.status()} ${await created.text()}`).toBe(true)
  const pageId = ((await created.json()) as { id: string }).id
  await page.goto(`/monitoring?tab=pages&page=${pageId}`)
  await expect(page.getByRole('dialog', { name: 'Page timeline' })).toBeVisible()
  // The timeline is a modal: close it to look at the page behind.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('tab', { name: 'Pages', selected: true })).toBeVisible()
  await expect(pagingLink).toHaveAttribute('aria-current', 'page')
  // The badge says what it counts.
  await expect(pagingLink.getByLabel(/unacknowledged page/)).toBeVisible()
})

test('journey: the palette finds settings by name, old name and provider (today: nothing)', async () => {
  const page = pages.admin
  await page.goto('/')
  const cases: [string, string, RegExp][] = [
    ['alert channels', 'Alert channels', /\/monitoring\?tab=channels/],
    ['reminders', 'Due-date reminders', /\/settings\/reminders/],
    ['slack', 'Alert channels', /\/monitoring\?tab=channels/],
    ['members', 'People', /\/users/],
    ['conversations', 'Chats', /\/conversations/],
    ['telegram', 'Personal paging', /\/account#paging/],
  ]
  for (const [term, result, url] of cases) {
    const palette = await openPalette(page)
    await palette.getByRole('textbox').fill(term)
    const option = palette.getByRole('option', { name: new RegExp(`^${result}`) }).first()
    await expect(option, `"${term}" finds ${result}`).toBeVisible()
    await option.click()
    await expect(page).toHaveURL(url)
  }
})

test('account sections scroll into view, and Profile goes back to the top', async () => {
  const page = pages.member
  await page.goto('/account#paging')
  await expect(page.locator('#paging')).toBeInViewport()
  const palette = await openPalette(page)
  await palette.getByRole('textbox').fill('profile')
  await palette
    .getByRole('option', { name: /^Profile/ })
    .first()
    .click()
  await expect(page).toHaveURL(/\/account#profile$/)
  await expect(page.locator('#profile')).toBeInViewport()
  await expect(page.locator('#paging')).not.toBeInViewport()
  // Straight from one section to another, the latest wins.
  await page.goto('/account#devices')
  await page.goto('/account#security')
  await expect(page.locator('#security')).toBeInViewport()
})

test('journey: message a teammate in 2 clicks (was 3)', async () => {
  const j = journey(pages.admin)
  await j.page.goto('/')
  await j.click(j.page.getByRole('button', { name: /^Direct messages/ }))
  await j.click(j.page.getByRole('button', { name: new RegExp(PEOPLE.member.name) }))
  await expect(j.page.getByPlaceholder(`Message ${PEOPLE.member.name}…`)).toBeVisible()
  expect(j.clicks).toBe(2)
})

test('the sidebar keeps its place on detail pages', async () => {
  const page = pages.member
  await page.goto(ticketPath)
  await expect(sidebar(page, 'Main').getByRole('link', { name: /^Tickets/ })).toHaveAttribute('aria-current', 'page')
  await page.goto('/projects/WEB/1')
  await expect(sidebar(page, 'Projects').getByRole('link', { name: /^Website/ })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await page.goto('/issues')
  await expect(sidebar(page, 'Operations').getByRole('link', { name: /^Status page/ })).toHaveAttribute(
    'aria-current',
    'page',
  )
})

test('Projects: collapsing keeps All projects and the project you are in, per person', async () => {
  const page = pages.admin
  const all = await projectNames(contexts.admin.request)
  const allProjects = `All projects (${all.length})`
  // Website sorts seventh: outside the first six, it shows while you're in it.
  await page.goto('/projects/WEB')
  await expect.poll(() => names(page, 'Projects')).toEqual([...all.slice(0, 6), 'Website', allProjects])
  const toggle = page.getByRole('button', { name: 'Projects', exact: true })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(() => names(page, 'Projects')).toEqual(['Website', allProjects])
  await page.goto('/')
  await expect.poll(() => names(page, 'Projects')).toEqual([allProjects])
  // The server renders it collapsed already (no flash of the full list).
  const html = await (await contexts.admin.request.get('/')).text()
  expect(html).toMatch(
    /<button[^>]*aria-expanded="false"[^>]*aria-controls="sidebar-projects"|<button[^>]*aria-controls="sidebar-projects"[^>]*aria-expanded="false"/,
  )
  expect(html).not.toContain('href="/projects/ANL"')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Projects', exact: true })).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(() => names(page, 'Projects')).toEqual([allProjects])
  // Someone else in another session still has it open.
  await pages.member.goto('/')
  await expect.poll(async () => (await names(pages.member, 'Projects')).length).toBe(7)
  await page.getByRole('button', { name: 'Projects', exact: true }).click()
  await expect.poll(async () => (await names(page, 'Projects')).length).toBe(7)
})

test('notifications: the bell counts every unread one from the first load, and is the only entry', async () => {
  // Give the member a few: assignments notify.
  const member = (await (await contexts.member.request.get('/api/account')).json()) as { user: { id: string } }
  for (const title of ['First for the member', 'Second for the member', 'Third for the member']) {
    const made = await contexts.admin.request.post('/api/tickets', {
      multipart: { title, info: 'Please look.' },
      headers: origin,
    })
    const { id } = (await made.json()) as { id: number }
    await contexts.admin.request.patch(`/api/tickets/${id}`, { data: { assigneeId: member.user.id }, headers: origin })
  }
  const { count } = (await (await contexts.member.request.get('/api/notifications/unread-count')).json()) as {
    count: number
  }
  expect(count).toBeGreaterThanOrEqual(3)
  const page = await contexts.member.newPage()
  await page.goto('/tickets')
  const bell = page.getByRole('button', { name: /^Notifications/ })
  await expect(bell).toHaveCount(1)
  await expect(bell).toHaveAccessibleName(`Notifications, ${count} unread`)
  await bell.click()
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible()
  await page.close()
})

test('signing in as someone else without a reload forgets the last account', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  const signIn = async (email: string, password: string, open = true) => {
    if (open) await page.goto('/auth/login')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page).toHaveURL(/\/$/)
  }
  await signIn(PEOPLE.member.email, PEOPLE.member.password)
  await expect(sidebar(page, 'Operations').getByRole('link', { name: /^Paging/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Notifications, \d+ unread/ })).toBeVisible()
  // Sign out from the account menu: the app stays loaded.
  await page.getByRole('button', { name: /^Account menu/ }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/auth\/login/)
  // Still the same loaded app: sign in on the page we landed on.
  await signIn(PEOPLE.external.email, PEOPLE.external.password, false)
  await expect(sidebar(page, 'Main')).toBeVisible()
  await expect.poll(() => names(page, 'Main')).toEqual(['Home', 'My tickets', 'Status'])
  for (const menu of ['Operations', 'Projects'] as const) await expect(sidebar(page, menu)).toHaveCount(0)
  const { count } = (await (await context.request.get('/api/notifications/unread-count')).json()) as { count: number }
  await expect(page.getByRole('button', { name: /^Notifications/ })).toHaveAccessibleName(
    count ? `Notifications, ${count} unread` : 'Notifications',
  )
  await context.close()
})

test('keyboard: G then a letter goes places', async () => {
  const page = pages.member
  await page.goto('/')
  // Until the app has hydrated, nothing listens to the keys: retry the pair until it lands.
  for (const [key, url] of [
    ['t', /\/tickets$/],
    ['c', /\/conversations/],
    ['h', /\/$/],
  ] as const) {
    await expect(async () => {
      await page.keyboard.press('g')
      await page.keyboard.press(key)
      await expect(page).toHaveURL(url, { timeout: 1_000 })
    }).toPass({ timeout: 20_000 })
  }
})

test('phones: main actions stay visible and are at least 44 px; nothing overflows at 320 px', async () => {
  const tall = async (locator: Locator) => {
    const box = await locator.boundingBox()
    expect(box, 'visible').not.toBeNull()
    expect(box!.height).toBeGreaterThanOrEqual(44)
    expect(box!.width).toBeGreaterThanOrEqual(44)
  }
  for (const width of [390, 320]) {
    const member = pages.member
    await member.setViewportSize({ width, height: 800 })
    for (const path of ['/', '/tickets']) {
      await member.goto(path)
      await tall(member.getByRole('link', { name: 'New ticket', exact: true }).first())
      await tall(member.getByRole('button', { name: /^Notifications/ }))
      expect(await member.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
    // The sidebar is a drawer on phones: its rows are tall enough to tap.
    await member.getByRole('button', { name: 'Open sidebar' }).click()
    for (const link of await sidebar(member, 'Main').getByRole('link').all()) await tall(link)
    await tall(member.getByRole('button', { name: 'New', exact: true }))
    await member.keyboard.press('Escape')

    const external = pages.external
    await external.setViewportSize({ width, height: 800 })
    await external.goto('/')
    await tall(external.getByRole('link', { name: 'Report an issue', exact: true }).first())
    expect(await external.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await pages.member.setViewportSize({ width: 1280, height: 720 })
  await pages.external.setViewportSize({ width: 1280, height: 720 })
})
