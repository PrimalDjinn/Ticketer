// Playwright's web server (see playwright.config.ts): the built Node server on a fresh database.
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

await import(server)
