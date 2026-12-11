#!/usr/bin/env node
// @ts-check
/**
 * Prettier for the files a branch adds; existing files keep their current layout.
 *
 *   node scripts/lint/format-new.mjs            check (pnpm format:check, CI)
 *   node scripts/lint/format-new.mjs --write    format them (pnpm format)
 *   node scripts/lint/format-new.mjs --all      check every file (for the one-time reformat; see README)
 *
 * "Added" means added since the branch left the base branch (FORMAT_BASE, default origin/staging), plus staged and
 * untracked new files. Most existing files predate Prettier: reformatting them on every touch would conflict with every
 * open branch, so they get one full reformat later, when few branches are open.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const write = process.argv.includes('--write')
const all = process.argv.includes('--all')
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const base = process.env.FORMAT_BASE || 'origin/staging'

const git = (/** @type {string[]} */ ...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean)

/** @type {Set<string>} */
const files = new Set()
if (all) {
  for (const file of git('ls-files', '-z')) files.add(file)
} else {
  let mergeBase = ''
  try {
    mergeBase = execFileSync('git', ['merge-base', base, 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    console.warn(
      `format: ${base} not found (set FORMAT_BASE or fetch it); checking only staged and untracked new files.`,
    )
  }
  if (mergeBase)
    for (const file of git('diff', '-z', '--name-only', '--diff-filter=A', mergeBase, 'HEAD')) files.add(file)
  for (const file of git('diff', '-z', '--name-only', '--diff-filter=A', '--cached')) files.add(file)
  for (const file of git('ls-files', '-z', '--others', '--exclude-standard')) files.add(file)
}
const list = [...files].filter((file) => existsSync(path.join(root, file)))
if (!list.length) {
  console.log('format: no new files to check.')
  process.exit(0)
}

const prettier = path.join(
  path.dirname(createRequire(import.meta.url).resolve('prettier/package.json')),
  'bin',
  'prettier.cjs',
)
const result = spawnSync(
  process.execPath,
  [prettier, write ? '--write' : '--check', '--ignore-unknown', '--no-error-on-unmatched-pattern', ...list],
  {
    cwd: root,
    stdio: 'inherit',
  },
)
if (result.status && !write) console.error('\nRun `pnpm format` to format the files above.')
process.exit(result.status ?? 1)
