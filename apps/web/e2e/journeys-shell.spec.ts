import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { PEOPLE, journey, openPalette, roleContexts, sidebar, type Role } from './helpers'

/**
 * Package 1 of the UX overhaul (design/ux/decisions.md): the shell, names and entry points, for every role, with the
 * journeys' click-count targets. Runs after support-journey.spec.ts, which creates the admin.
 */
test.describe.configure({ mode: 'serial' })

let contexts: Record<Role, BrowserContext>
let guest: BrowserContext
const pages = {} as Record<Role, Page>
let ticketPath = ''

test.beforeAll(async ({ browser, baseURL }) => {
  contexts = await roleContexts(browser, baseURL!)
  guest = await browser.newContext()
  const origin = { origin: new URL(baseURL!).origin }
  const admin = contexts.admin.request
  // A project with a task, and a ticket, for the detail pages.
  await admin.post('/api/projects', { data: { name: 'Website', key: 'WEB' }, headers: origin })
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
  ticketPath = `/tickets/${((await ticket.json()) as { id: number }).id}`
  for (const role of Object.keys(contexts) as Role[]) pages[role] = await contexts[role].newPage()
})

test.afterAll(async () => {
  for (const context of Object.values(contexts ?? {})) await context.close()
  await guest?.close()
})

async function names(page: Page, menu: Parameters<typeof sidebar>[1]) {
  return (await sidebar(page, menu).getByRole('link').allInnerTexts()).map((t) => t.split('\n')[0]!.trim())
}

test('the team sidebar: queues first, then Operations, then Projects; admin pages in the footer', async () => {
  const page = pages.admin
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible()
  expect(await names(page, 'Main')).toEqual(['Home', 'Chats', 'Tickets', 'My tasks'])
  expect(await names(page, 'Operations')).toEqual(['Monitoring', 'Paging', 'Status page'])
  expect(await names(page, 'Projects')).toEqual(['Website', 'All projects (1)'])
  expect(await names(page, 'Administration')).toEqual(['People', 'Settings'])
  // Notifications and New ticket aren't places in the sidebar any more.
  await expect(page.getByRole('link', { name: /^Notifications/ })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'New ticket', exact: true }).and(page.locator('nav *'))).toHaveCount(0)
})

test('members and viewers: no People or Settings; viewers can only create a ticket', async () => {
  for (const role of ['member', 'viewer'] as const) {
    const page = pages[role]
    await page.goto('/')
    expect(await names(page, 'Main')).toEqual(['Home', 'Chats', 'Tickets', 'My tasks'])
    expect(await names(page, 'Operations')).toEqual(['Monitoring', 'Paging', 'Status page'])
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

test('people outside the team: Home, My tickets and Status only, and nothing of the team', async ({ baseURL }) => {
  const page = pages.external
  await page.goto('/')
  expect(await names(page, 'Main')).toEqual(['Home', 'My tickets', 'Status'])
  for (const menu of ['Operations', 'Projects', 'Administration'] as const)
    await expect(sidebar(page, menu)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Report an issue' }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /^Direct messages/ })).toHaveCount(0)
  // The palette offers their places only.
  const palette = await openPalette(page)
  await expect(palette.getByRole('option', { name: /^My tickets/ })).toBeVisible()
  for (const hidden of ['Chats', 'Monitoring', 'People', 'Settings', 'Alert channels', 'Personal paging'])
    await expect(palette.getByRole('option', { name: new RegExp(`^${hidden}`) })).toHaveCount(0)
  await page.keyboard.press('Escape')
  // The operations counts are the team's (the server doesn't even say the route exists).
  const response = await contexts.external.request.get('/api/me/operations', {
    headers: { origin: new URL(baseURL!).origin },
  })
  expect([403, 404]).toContain(response.status())
})

test('guests get the public help page, without the team shell', async ({ baseURL }) => {
  const page = await guest.newPage()
  await page.goto('/')
  await expect(sidebar(page, 'Main')).toHaveCount(0)
  for (const name of ['Chats', 'Monitoring', 'Paging', 'People', 'Settings'])
    await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0)
  const response = await guest.request.get('/api/me/operations', { headers: { origin: new URL(baseURL!).origin } })
  expect([401, 403, 404]).toContain(response.status())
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

test('notifications have one entry point, the bell, with a count', async () => {
  const page = pages.admin
  await page.goto('/tickets')
  const bell = page.getByRole('button', { name: /^Notifications/ })
  await expect(bell).toHaveCount(1)
  await bell.click()
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible()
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

test('phones: the main action stays visible', async () => {
  const page = pages.member
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/tickets')
  await expect(page.getByRole('link', { name: 'New ticket' })).toBeVisible()
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'New ticket' })).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 720 })
})
