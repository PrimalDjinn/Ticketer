// Playwright's managed-mode web server (see playwright.config.ts, project `managed`). A managed workspace gets its owner
// from the control plane, so first the built server runs self-hosted on a fresh database, where the first person to
// register becomes the admin, the ordinary way. Then the same database is served in managed mode (NUXT_MANAGED=true,
// a made-up workspace and service). Nothing in the app is bypassed.
import { spawn } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const server = fileURLToPath(new URL('../.output/server/index.mjs', import.meta.url))
if (!existsSync(server)) {
  console.error('No build found at .output/server/index.mjs. Run `pnpm build:node` first.')
  process.exit(1)
}
const url = process.env.LIBSQL_URL ?? ''
if (!url.startsWith('file:')) {
  console.error('LIBSQL_URL must be a file: URL for a throwaway database.')
  process.exit(1)
}
const file = url.startsWith('file://') ? fileURLToPath(url) : url.slice('file:'.length)
for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(file + suffix, { force: true })

const admin = JSON.parse(process.env.E2E_MANAGED_ADMIN ?? '{}')
const seedPort = Number(process.env.PORT) + 1
const seedUrl = `http://127.0.0.1:${seedPort}`

// 1. Self-hosted, on another port: register the first account (the admin).
const seed = spawn(process.execPath, [server], {
  env: { ...process.env, PORT: String(seedPort), NUXT_MANAGED: '' },
  stdio: 'inherit',
})
const deadline = Date.now() + 60_000
for (;;) {
  if (Date.now() > deadline) throw new Error('The self-hosted server did not start')
  const up = await fetch(`${seedUrl}/healthz`).then(
    (r) => r.ok,
    () => false,
  )
  if (up) break
  await new Promise((resolve) => setTimeout(resolve, 250))
}
const registered = await fetch(`${seedUrl}/api/auth/register`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: seedUrl },
  body: JSON.stringify(admin),
})
if (!registered.ok) throw new Error(`Registering the admin failed: ${registered.status} ${await registered.text()}`)
const stopped = new Promise((resolve) => seed.once('exit', resolve))
seed.kill('SIGTERM')
await stopped

// 2. The same database, managed.
Object.assign(process.env, {
  NUXT_MANAGED: 'true',
  NUXT_WORKSPACE_ID: 'ws_e2e_example',
  NUXT_MANAGED_NAME: 'Example Hosting',
  NUXT_MANAGED_CONSOLE_URL: 'https://console.example.com',
})
await import(server)
