import { test } from 'node:test'
import assert from 'node:assert/strict'
import { translateSyncedLinks } from './github-links.ts'

const origin = 'https://tickets.example.com'
const mappings = [{ taskId: 42, projectKey: 'OPS', taskNumber: 7, githubUrl: 'https://github.com/team/infra/issues/12', comments: [{ id: 8, githubId: 99 }] }]
const local = `${origin}/projects/OPS/7`
const remote = mappings[0]!.githubUrl

test('translates task links and mapped comments in both directions, preserving labels', () => {
  assert.equal(translateSyncedLinks(`[Work](${origin}/projects/OPS?task=42)`, origin, mappings, 'github'), `[Work](${remote})`)
  assert.equal(translateSyncedLinks(`${local}#comment-8`, origin, mappings, 'github'), `${remote}#issuecomment-99`)
  assert.equal(translateSyncedLinks(`[Reply](${remote}#issuecomment-99)`, origin, mappings, 'ticketer'), `[Reply](${local}#comment-8)`)
  assert.equal(translateSyncedLinks(remote, origin, mappings, 'ticketer'), local)
})

test('unmapped tasks, comments and foreign hosts retain the original URL', () => {
  for (const value of [`${local}#comment-9`, `${origin}/projects/OPS/99`, 'https://other.example.com/projects/OPS/7']) {
    assert.equal(translateSyncedLinks(value, origin, mappings, 'github'), value)
  }
  assert.equal(translateSyncedLinks(`${remote}#issuecomment-100`, origin, mappings, 'ticketer'), `${remote}#issuecomment-100`)
})

test('code fences, inline code and indented examples remain unchanged', () => {
  for (const code of [`\`${local}\``, `\`\`\`md\n${local}\n\`\`\``, `~~~\n${local}\n~~~`, `    ${local}`]) {
    assert.equal(translateSyncedLinks(code, origin, mappings, 'github'), code)
  }
  assert.equal(translateSyncedLinks(`See ${local}.`, origin, mappings, 'github'), `See ${remote}.`)
})
