#!/usr/bin/env node
// @ts-check
/**
 * Naming-family check (see README.md in this folder).
 *
 *   node scripts/structure/check.mjs                    tracked and new (not ignored) files in the working tree
 *   node scripts/structure/check.mjs --index            what is staged (the pre-commit hook)
 *   node scripts/structure/check.mjs --update-baseline  record today's families in baseline.json
 *
 * Families listed in baseline.json existed before the check did; they pass until a module joins them.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { compareWithBaseline, familyKey, findFamilies, loadConfig } from './families.mjs'

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const index = process.argv.includes('--index')
const update = process.argv.includes('--update-baseline')
const baselineFile = path.join(root, 'scripts/structure/baseline.json')

const files = execFileSync(
  'git',
  index ? ['ls-files', '--cached', '-z'] : ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  },
)
  .split('\0')
  // The working tree check skips deleted files; the index check trusts the index.
  .filter((file) => file && (index || existsSync(path.join(root, file))))

const families = findFamilies(files, loadConfig(root))

if (update) {
  const baseline = Object.fromEntries(families.map((family) => [familyKey(family), family.members]))
  mkdirSync(path.dirname(baselineFile), { recursive: true })
  writeFileSync(baselineFile, `${JSON.stringify(baseline, null, 2)}\n`)
  console.log(`Recorded ${families.length} naming families in ${path.relative(root, baselineFile)}.`)
  process.exit(0)
}

/** @type {Record<string, string[]>} */
const baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, 'utf8')) : {}
const { fresh, stale } = compareWithBaseline(families, baseline)

for (const { family, added } of fresh) {
  const where = family.directory
  if (family.redundant) {
    console.error(`${where}: drop the '${family.prefix}' prefix from ${family.members[0]}; the folder already says it`)
  } else {
    const joined = added.length < family.members.length ? ` (new: ${added.join(', ')})` : ''
    console.error(
      `${where}: group the '${family.prefix}' modules in the folder ${family.prefix}/: ${family.members.join(', ')}${joined}`,
    )
  }
}
if (stale.length) {
  console.log(
    `${stale.length} baseline entr${stale.length === 1 ? 'y is' : 'ies are'} fixed; run with --update-baseline to drop:`,
  )
  for (const key of stale) console.log(`  ${key}`)
}
if (fresh.length) {
  console.error(
    `\n${fresh.length} naming famil${fresh.length === 1 ? 'y needs' : 'ies need'} a folder. See scripts/structure/README.md.`,
  )
  process.exitCode = 1
} else {
  console.log(`Naming families are grouped (${Object.keys(baseline).length - stale.length} older ones baselined).`)
}
