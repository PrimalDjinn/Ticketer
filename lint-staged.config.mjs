// pre-commit (see "simple-git-hooks" in package.json): checks only what is staged.
// Prettier formats only files the commit adds; see scripts/lint/format-new.mjs for why existing files are left alone.
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const quote = (files) => files.map((file) => JSON.stringify(file)).join(' ')

function added(files) {
  const staged = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=A', '-z'], {
    cwd: root,
    encoding: 'utf8',
  })
  const set = new Set(
    staged
      .split('\0')
      .filter(Boolean)
      .map((file) => path.join(root, file)),
  )
  return files.filter((file) => set.has(file))
}

export default {
  '*.{js,mjs,cjs,ts,mts,cts,vue}': (files) => `oxlint --deny-warnings ${quote(files)}`,
  '*.vue': (files) => `node scripts/lint/vue-templates.mjs ${quote(files)}`,
  '*': (files) => {
    const fresh = added(files)
    return fresh.length ? [`prettier --write --ignore-unknown ${quote(fresh)}`] : []
  },
}
