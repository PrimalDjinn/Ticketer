import { expect, test } from '@playwright/test'
import { MANAGED_ADMIN, call } from './helpers'

/**
 * A brand-new workspace (the managed project's server has only its admin): Home leads with setup, above the empty
 * queues, and Hide keeps it hidden, on the server too. Runs before managed-plan.managed.ts, which changes nothing here.
 */
test('a brand-new admin sees setup first, and can hide it and bring it back', async ({ page, baseURL }) => {
  const signedIn = await call(page.context().request, baseURL!, 'POST', '/api/auth/login', MANAGED_ADMIN)
  expect(signedIn.ok()).toBe(true)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const setup = page.locator('[data-setup="lead"]')
  await expect(setup).toBeVisible()
  await expect(setup).toContainText('Set up email')
  await expect(setup).toContainText('Invite your team')
  const needs = page.locator('[data-queue="needs-you"]')
  await expect(needs).toContainText('Nothing is waiting on you.')
  expect((await setup.boundingBox())!.y).toBeLessThan((await needs.boundingBox())!.y)

  await setup.getByRole('button', { name: 'Hide' }).click()
  await expect(page.locator('[data-setup]')).toHaveCount(0)
  expect(await (await page.context().request.get('/')).text()).not.toContain('data-setup')
  await page.reload()
  await expect(page.locator('[data-setup]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Show setup' }).click()
  await expect(page.locator('[data-setup="lead"]')).toBeVisible()
})
