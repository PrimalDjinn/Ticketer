#!/usr/bin/env node
// @ts-check
/**
 * Template rules oxlint cannot check (it lints only the <script> blocks of .vue files).
 *
 *   node scripts/lint/vue-templates.mjs [file.vue …]    the given files, or every tracked .vue file
 *
 * no-v-html  AGENTS.md: text people write is rendered with <MDC :value="…" :parser-options="userMarkdown" />,
 *            never with v-html. For a reviewed exception, put `<!-- lint-allow v-html: why -->` on the line above.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * @param {string} source a .vue file
 * @returns {{ line: number, rule: string, message: string }[]}
 */
export function checkTemplate(source) {
  const problems = []
  const lines = source.split('\n')
  lines.forEach((text, i) => {
    if (!/(^|[\s<])(v-html|:innerHTML|v-bind:innerHTML)\s*=/.test(text)) return
    if (/<!--\s*lint-allow v-html:\s*(?!-->)\S/.test(lines[i - 1] ?? '')) return
    problems.push({
      line: i + 1,
      rule: 'no-v-html',
      message:
        'Render text people write with <MDC :value="…" :parser-options="userMarkdown" />, never v-html (AGENTS.md).',
    })
  })
  return problems
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const given = process.argv.slice(2).filter((file) => file.endsWith('.vue'))
  const files = given.length
    ? given
    : execFileSync('git', ['ls-files', '-z', '*.vue'], { encoding: 'utf8' }).split('\0').filter(Boolean)
  let count = 0
  for (const file of files) {
    for (const problem of checkTemplate(readFileSync(file, 'utf8'))) {
      console.error(`${file}:${problem.line}: ${problem.rule}: ${problem.message}`)
      count++
    }
  }
  if (count) process.exitCode = 1
}
