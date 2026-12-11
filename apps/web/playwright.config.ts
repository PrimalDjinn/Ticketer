import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests in a real browser against the built Node server (`pnpm build:node` first).
 *
 *   pnpm e2e                                     starts .output/server/index.mjs on a fresh database
 *   PLAYWRIGHT_BASE_URL=http://… pnpm e2e        uses a server you started (its first account must not exist yet)
 *
 * E2E_PORT (default 3150) and E2E_DB (default tenzi-e2e.db in the temp folder) pick the port and the database file;
 * the file is deleted before the server starts.
 */
const external = process.env.PLAYWRIGHT_BASE_URL
const port = Number(process.env.E2E_PORT || 3150)
const baseURL = external || `http://127.0.0.1:${port}`
const database = process.env.E2E_DB || join(tmpdir(), 'tenzi-e2e.db')

export default defineConfig({
  testDir: 'e2e',
  // One journey on one database: the steps build on each other.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['github'], ['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  // `setup` creates the accounts (e2e/auth.setup.ts); every spec runs after it. Any `*.spec.ts` in e2e/ is picked up:
  // a new spec can't be left out by a narrower pattern.
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    { name: 'chromium', testMatch: /.*\.spec\.ts/, dependencies: ['setup'], use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: external
    ? undefined
    : {
        command: 'node e2e/serve.mjs',
        url: `${baseURL}/healthz`,
        reuseExistingServer: false,
        timeout: 120_000,
        stdout: 'pipe',
        stderr: 'pipe',
        env: {
          HOST: '127.0.0.1',
          PORT: String(port),
          LIBSQL_URL: `file:${database}`,
          // Only ever protects throwaway test data.
          NUXT_APP_SECRET: process.env.NUXT_APP_SECRET || 'e2e-only-secret-not-used-anywhere-else-0123456789',
        },
      },
})
