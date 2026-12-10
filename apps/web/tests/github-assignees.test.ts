import assert from 'node:assert/strict'
import { test } from 'node:test'
import { incomingGithubAssignee, outgoingGithubAssignees } from '../shared/utils/github-assignees.ts'

const members = new Map([[11, 'ana'], [22, 'lee']])
const ana = { id: 11, login: 'renamed-ana' }
const lee = { id: 22, login: 'lee' }
const githubOnly = { id: 33, login: 'ana' }

test('imports one mapped account by ID even alongside GitHub-only assignees', () => {
  assert.equal(incomingGithubAssignee([githubOnly.id, ana.id], members, null), 'ana')
  assert.equal(incomingGithubAssignee([lee.id], members, 'ana'), 'lee')
  assert.equal(incomingGithubAssignee([githubOnly.id], members, null), undefined)
})

test('does not choose an arbitrary assignee when multiple mapped people are assigned', () => {
  assert.equal(incomingGithubAssignee([ana.id, lee.id], members, null), undefined)
  assert.equal(incomingGithubAssignee([lee.id, ana.id], members, 'ana'), undefined)
  assert.equal(incomingGithubAssignee([ana.id, ana.id], members, null), 'ana')
})

test('unassignment clears the mapped assignee and preserves local-only assignments', () => {
  assert.equal(incomingGithubAssignee([githubOnly.id], members, 'ana'), null)
  assert.equal(incomingGithubAssignee([], members, 'ana'), null)
  assert.equal(incomingGithubAssignee([], members, 'local-only'), undefined)
  assert.equal(incomingGithubAssignee([ana.id], members, 'ana'), undefined)
})

test('reassignment and clearing remove only mapped accounts, not username matches', () => {
  assert.deepEqual(outgoingGithubAssignees([ana, githubOnly], members, 'lee'), { add: 22, remove: [ana] })
  assert.deepEqual(outgoingGithubAssignees([ana, lee, githubOnly], members, null), { add: undefined, remove: [ana, lee] })
})

test('leaves GitHub alone for an unmapped target or when it already matches', () => {
  assert.equal(outgoingGithubAssignees([ana, githubOnly], members, 'local-only'), undefined)
  assert.deepEqual(outgoingGithubAssignees([ana, githubOnly], members, 'ana'), { add: undefined, remove: [] })
})
