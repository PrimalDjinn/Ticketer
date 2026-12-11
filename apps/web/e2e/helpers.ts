import {
  expect,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test'

/** The first account on the fresh database (support-journey.spec.ts creates it); later journeys sign in as it. */
export const ADMIN = { email: 'e2e-admin@example.com', password: 'e2e-password-123' }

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

export async function signIn(context: BrowserContext, baseURL: string, email: string, password: string) {
  const response = await call(context.request, baseURL, 'POST', '/api/auth/login', { email, password })
  expect(response.ok(), `sign in as ${email}: ${response.status()}`).toBe(true)
}

/**
 * Creates the member, the viewer and the person outside the team (once), by opening sign-up for each role in turn,
 * then puts sign-up back to invitation only. Returns a signed-in context per role.
 */
export async function roleContexts(browser: Browser, baseURL: string): Promise<Record<Role, BrowserContext>> {
  const admin = await browser.newContext()
  await signIn(admin, baseURL, ADMIN.email, ADMIN.password)
  const contexts = { admin } as Record<Role, BrowserContext>
  for (const role of ['member', 'viewer', 'external'] as const) {
    const person = PEOPLE[role]
    const context = await browser.newContext()
    const login = await call(context.request, baseURL, 'POST', '/api/auth/login', {
      email: person.email,
      password: person.password,
    })
    if (!login.ok()) {
      expect((await call(admin.request, baseURL, 'PATCH', '/api/settings', { signup: role })).ok()).toBe(true)
      const registered = await call(context.request, baseURL, 'POST', '/api/auth/register', person)
      expect(registered.ok(), `register ${role}: ${registered.status()} ${await registered.text()}`).toBe(true)
    }
    contexts[role] = context
  }
  await call(admin.request, baseURL, 'PATCH', '/api/settings', { signup: 'invite' })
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
