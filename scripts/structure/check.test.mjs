import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const checker = fileURLToPath(new URL('./check.mjs', import.meta.url))

/** A throwaway Git repository; the checker runs inside it. */
function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'structure-check-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  // A hook runs with GIT_DIR/GIT_INDEX_FILE set for the real repository; the fixture must not inherit them.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
  const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', stdio: 'pipe' })
  const write = (file, content = 'export {}\n') => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), content)
  }
  const check = (...args) => spawnSync(process.execPath, [checker, ...args], { cwd: root, env, encoding: 'utf8' })
  git('init', '--quiet')
  return { root, git, write, check }
}

test('passes a grouped tree and fails a new family', (t) => {
  const repo = fixture(t)
  for (const name of ['a', 'b', 'c']) repo.write(`src/ticket/${name}.ts`)
  assert.equal(repo.check().status, 0)
  for (const name of ['a', 'b', 'c']) repo.write(`src/chat-${name}.ts`)
  const result = repo.check()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /src: group the 'chat' modules in the folder chat\/: chat-a, chat-b, chat-c/)
})

test('baselined families pass until a module joins them', (t) => {
  const repo = fixture(t)
  for (const name of ['a', 'b', 'c']) repo.write(`src/chat-${name}.ts`)
  assert.equal(repo.check('--update-baseline').status, 0)
  assert.equal(repo.check().status, 0)
  repo.write('src/chat-d.ts')
  const result = repo.check()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /\(new: chat-d\)/)
})

test('a file moved next to a baselined family is checked', (t) => {
  const repo = fixture(t)
  for (const name of ['a', 'b', 'c']) repo.write(`src/chat-${name}.ts`)
  repo.write('lib/chat-e.ts')
  repo.check('--update-baseline')
  repo.git('add', '-A')
  repo.git('mv', 'lib/chat-e.ts', 'src/chat-e.ts')
  assert.equal(repo.check('--index').status, 1)
})

test('--index checks what is staged, not the working tree', (t) => {
  const repo = fixture(t)
  for (const name of ['a', 'b', 'c']) repo.write(`src/chat-${name}.ts`)
  repo.git('add', '-A')
  unlinkSync(path.join(repo.root, 'src/chat-c.ts'))
  assert.equal(repo.check().status, 0, 'the working tree has two modules')
  assert.equal(repo.check('--index').status, 1, 'the index still has three')
  // Untracked work does not block a commit.
  repo.git('rm', '--cached', '--quiet', 'src/chat-c.ts')
  for (const name of ['x', 'y', 'z']) repo.write(`lib/draft-${name}.ts`)
  assert.equal(repo.check('--index').status, 0)
})

test('exemptions in .structurelint.json apply', (t) => {
  const repo = fixture(t)
  for (const name of ['a', 'b', 'c']) repo.write(`server/api/chat-${name}.ts`)
  assert.equal(repo.check().status, 1)
  repo.write(
    '.structurelint.json',
    JSON.stringify({ filenameEntrypoints: [{ pattern: 'server/api/**', reason: 'URLs' }] }),
  )
  assert.equal(repo.check().status, 0)
})
