import { expect, test as setup } from '@playwright/test'
import { ADMIN, PEOPLE, authFile, call } from './helpers'

/**
 * Runs before every spec (playwright.config.ts): on the fresh database, the first person to register becomes the
 * admin, then a member, a viewer and a person outside the team get accounts. Each role's sign-in is saved
 * (e2e/.auth/<role>.json, ignored by git) for the specs to start from.
 */
setup(
  'the first person to register becomes the admin; the other roles get accounts',
  async ({ page, browser, baseURL }) => {
    await page.goto('/auth/register')
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
    await page.getByLabel('Email').fill(ADMIN.email)
    await page.getByLabel('Password', { exact: true }).fill(ADMIN.password)
    await page.getByLabel('Confirm password').fill(ADMIN.password)
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible()
    await page.context().storageState({ path: authFile('admin') })

    // The others sign up while sign-up is open to their role, then it goes back to invitation only.
    const admin = page.context().request
    for (const role of ['member', 'viewer', 'external'] as const) {
      expect((await call(admin, baseURL!, 'PATCH', '/api/settings', { signup: role })).ok()).toBe(true)
      const context = await browser.newContext()
      const registered = await call(context.request, baseURL!, 'POST', '/api/auth/register', PEOPLE[role])
      expect(registered.ok(), `register ${role}: ${registered.status()} ${await registered.text()}`).toBe(true)
      await context.storageState({ path: authFile(role) })
      await context.close()
    }
    expect((await call(admin, baseURL!, 'PATCH', '/api/settings', { signup: 'invite' })).ok()).toBe(true)
  },
)
