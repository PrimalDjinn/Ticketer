#!/usr/bin/env node
/**
 * `pnpm generate:native`: the pages, built client-only for the desktop and mobile apps (NUXT_TARGET=native, see
 * nuxt.config.ts) into .output-native/public.
 *
 * A script rather than `NUXT_TARGET=native nuxt generate` in package.json: Windows' shell doesn't take that syntax,
 * and the Windows app build runs this.
 */
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

// Run the project's own Nuxt CLI with this Node, so it works with or without node_modules/.bin on PATH.
const nuxtBin = join(dirname(createRequire(import.meta.url).resolve('nuxt/package.json')), 'bin', 'nuxt.mjs')
const result = spawnSync(process.execPath, [nuxtBin, 'generate', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, NUXT_TARGET: 'native' },
})
if (result.error) console.error('[tenzi] could not start the Nuxt build:', result.error.message)
process.exit(result.status ?? 1)
