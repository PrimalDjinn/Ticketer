import { expect, test } from '@playwright/test'
import { MANAGED_ADMIN, call, journey } from './helpers'

/**
 * A workspace run by a hosting service (managed mode, playwright.config.ts project `managed`). The e2e server has no
 * signed plan, so the plan is "unverified": the case an admin most needs to find.
 */
test.beforeEach(async ({ page, baseURL }) => {
  const signedIn = await call(page.context().request, baseURL!, 'POST', '/api/auth/login', MANAGED_ADMIN)
  expect(signedIn.ok(), `sign in: ${signedIn.status()}`).toBe(true)
})

test('managed: Plan comes right after Overview, needs attention when unverified, and Usage is 2 clicks away', async ({
  page,
  baseURL,
}) => {
  const settings = await call(page.context().request, baseURL!, 'GET', '/api/settings')
  expect(await settings.json()).toMatchObject({ managed: true })

  await page.setViewportSize({ width: 1440, height: 900 })
  const j = journey(page)
  await page.goto('/')
  await j.click(page.getByRole('navigation').getByRole('link', { name: 'Settings', exact: true }).first())
  await expect(page).toHaveURL(/\/settings$/)

  // The side menu: Overview, then Plan.
  const menu = page.getByRole('navigation', { name: 'Settings' })
  await expect
    .poll(async () => (await menu.getByRole('link').allTextContents()).slice(0, 2).map((x) => x.trim()))
    .toEqual(['Overview', 'Plan'])

  // The overview: an unverified plan needs attention, first.
  const attention = page.getByRole('region', { name: 'Needs attention' })
  await expect(attention.getByRole('link', { name: /Plan/ })).toContainText('Your plan could not be verified')
  await expect(page.locator('[data-settings-state]').first()).toHaveAttribute('data-settings-state', 'attention')

  await j.click(menu.getByRole('link', { name: 'Plan', exact: true }))
  await expect(page).toHaveURL(/\/settings\/plan$/)
  await expect(page.getByRole('heading', { name: 'Usage' })).toBeVisible()
  expect(j.clicks).toBe(2)
})
