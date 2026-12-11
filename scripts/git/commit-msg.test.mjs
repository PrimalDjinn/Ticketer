import assert from 'node:assert/strict'
import test from 'node:test'
import { checkMessage } from './commit-msg.mjs'

test('accepts conventional commits, with or without a scope', () => {
  for (const message of [
    'feat: merge duplicate tickets',
    'fix(support): keep the reply box choice',
    'feat(api)!: drop the v0 endpoints',
    'deps: nodemailer 10 (Dependabot #52)',
    'deps-dev: bump vitest',
    'deps(deps-dev): bump vitest from 5.1.1 to 5.1.2',
    'rfc: urgent paging',
    'chore: add quality tooling\n\nLonger explanation.',
  ]) {
    assert.equal(checkMessage(message), null, message)
  }
})

test('accepts merges, reverts, autosquash commits and Dependabot', () => {
  for (const message of [
    "Merge branch 'fix/login-rate-limit'",
    'Merge pull request #68 from ChibaLLC/feat/platform-batch',
    'Revert "feat: something"',
    'fixup! feat: merge duplicate tickets',
    'Bump vitest from 5.1.1 to 5.1.2 in /apps/web',
  ]) {
    assert.equal(checkMessage(message), null, message)
  }
})

test('skips git comment lines', () => {
  assert.equal(checkMessage('# Please enter the commit message\nfix: something\n# On branch x'), null)
})

test('rejects other messages', () => {
  for (const message of [
    'Bug fixes',
    'feature: x',
    'fix:no space',
    'fix: ',
    'Fix: capitalised type',
    '',
    '# only comments',
  ]) {
    assert.notEqual(checkMessage(message), null, message)
  }
  assert.match(checkMessage(`fix: ${'x'.repeat(100)}`) ?? '', /under 100/)
})
