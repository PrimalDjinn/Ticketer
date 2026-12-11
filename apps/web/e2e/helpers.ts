import { fileURLToPath } from 'node:url'
import {
  expect,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test'

/** The first account on the fresh database (e2e/auth.setup.ts creates it). */
export const ADMIN = { email: 'e2e-admin@example.com', password: 'e2e-password-123' }

/** The managed-mode server's admin (e2e/serve-managed.mjs registers it before switching to managed mode). */
export const MANAGED_ADMIN = { email: 'e2e-owner@example.com', password: 'e2e-password-123' }

export type Role = 'admin' | 'member' | 'viewer' | 'external'
export const PEOPLE: Record<Exclude<Role, 'admin'>, { email: string; name: string; password: string }> = {
  member: { email: 'e2e-member@example.com', name: 'e2e_member', password: 'e2e-password-123' },
  viewer: { email: 'e2e-viewer@example.com', name: 'e2e_viewer', password: 'e2e-password-123' },
  external: { email: 'e2e-customer@example.com', name: 'e2e_customer', password: 'e2e-password-123' },
}

/** Requests from a browser context carry its cookies; the server checks Origin on writes. */
export async function call(
  request: APIRequestContext,
  baseURL: string,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  data?: unknown,
) {
  const response = await request.fetch(path, { method, data, headers: { origin: new URL(baseURL).origin } })
  return response
}

/** Where e2e/auth.setup.ts saves each role's sign-in. */
export function authFile(role: Role) {
  return fileURLToPath(new URL(`./.auth/${role}.json`, import.meta.url))
}

/** A browser context per role, signed in as e2e/auth.setup.ts left them. */
export async function roleContexts(browser: Browser): Promise<Record<Role, BrowserContext>> {
  const contexts = {} as Record<Role, BrowserContext>
  for (const role of ['admin', 'member', 'viewer', 'external'] as const)
    contexts[role] = await browser.newContext({ storageState: authFile(role) })
  return contexts
}

/**
 * Counts the clicks a journey takes, so the test can assert the target from design/ux/decisions.md. Keyboard steps
 * (the palette) aren't clicks.
 */
export function journey(page: Page) {
  let clicks = 0
  return {
    async click(target: Locator) {
      clicks++
      await target.click()
    },
    get clicks() {
      return clicks
    },
    page,
  }
}

/** The sidebar's navigation menus, by their labels (layouts/default.vue). */
export function sidebar(page: Page, name: 'Main' | 'Operations' | 'Projects' | 'Administration') {
  return page.getByRole('navigation', { name, exact: true })
}

/**
 * Opens the command palette with Ctrl/Cmd+K. The page can show before the app has hydrated and the shortcut is
 * listening: press again until it opens, but never once it's open (a second press would close it).
 */
export async function openPalette(page: Page) {
  const palette = page.getByRole('dialog', { name: 'Search…' })
  await expect(async () => {
    if (!(await palette.isVisible())) await page.keyboard.press('ControlOrMeta+k')
    await expect(palette).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 20_000 })
  return palette
}
