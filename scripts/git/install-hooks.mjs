#!/usr/bin/env node
// @ts-check
/**
 * `prepare` script: installs the Git hooks configured under "simple-git-hooks" in package.json.
 * Skipped in CI, outside a Git checkout (Docker builds, tarballs) and with SKIP_INSTALL_SIMPLE_GIT_HOOKS=1.
 * Never fails the install: hooks are a convenience, CI runs the same checks.
 */
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'

if (process.env.CI || ['1', 'true'].includes(process.env.SKIP_INSTALL_SIMPLE_GIT_HOOKS ?? '')) process.exit(0)
if (spawnSync('git', ['rev-parse', '--git-dir'], { stdio: 'ignore' }).status !== 0) process.exit(0)

try {
  const bin = path.join(path.dirname(createRequire(import.meta.url).resolve('simple-git-hooks/package.json')), 'cli.js')
  const result = spawnSync(process.execPath, [bin], { stdio: 'inherit' })
  if (result.status !== 0) console.warn('Git hooks were not installed; run `pnpm exec simple-git-hooks` to retry.')
} catch {
  console.warn('simple-git-hooks is not installed; skipping Git hooks.')
}
