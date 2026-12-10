#!/usr/bin/env node
// @ts-check
/**
 * commit-msg hook: the first line follows Conventional Commits, `type(scope): what changed`.
 *
 *   node scripts/git/commit-msg.mjs <message-file>
 *
 * Merge commits, reverts made by `git revert`, fixup!/squash!/amend! commits and Dependabot's messages also pass.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Types used in this repository's history. */
export const TYPES = [
  'feat',
  'fix',
  'docs',
  'chore',
  'ci',
  'deps',
  'deps-dev',
  'refactor',
  'test',
  'perf',
  'build',
  'rfc',
  'revert',
]

const conventional = new RegExp(`^(?:${TYPES.join('|')})(?:\\([\\w./@-]+\\))?!?: \\S`)
const exempt = [
  /^Merge (?:branch|pull request|remote-tracking branch|tag|commit) /, // git merge, GitHub merges
  /^Revert ".+"/, // git revert
  /^(?:fixup|squash|amend)! /, // git commit --fixup, for autosquash
  /^Bump \S+ from \S+ to \S+/, // Dependabot without a configured prefix
]

/** @returns {string | null} what is wrong, or null when the message is fine */
export function checkMessage(/** @type {string} */ message) {
  const header = message
    .split('\n')
    .filter((line) => !line.startsWith('#')) // git's comment lines in the editor template
    .find((line) => line.trim())
  if (!header) return 'The commit message is empty.'
  if (exempt.some((pattern) => pattern.test(header))) return null
  if (!conventional.test(header)) {
    return `"${header}" is not a Conventional Commit.\nUse type(scope): what changed, with type one of: ${TYPES.join(', ')}. The scope is optional.\nExamples:\n  feat(tickets): merge duplicate tickets\n  fix: keep the reply box choice after reload`
  }
  if (header.length > 100)
    return `The first line is ${header.length} characters; keep it under 100 and put details in the body.`
  return null
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2]
  if (!file) {
    console.error('usage: commit-msg.mjs <message-file>')
    process.exit(2)
  }
  const problem = checkMessage(readFileSync(file, 'utf8'))
  if (problem) {
    console.error(`\n${problem}\n`)
    process.exit(1)
  }
}
