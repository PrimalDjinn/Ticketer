import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AUDIT_ACTIONS, AUDIT_AREAS, auditActionsIn, auditChanges, redactAuditData } from '../shared/utils/audit.ts'

test('keeps changed field names but never the values of fields outside the allowlist', () => {
  const before = { host: 'smtp.old.example.com', port: 587, password: 'enc:v1:aaa' }
  const after = { host: 'smtp.example.com', port: 587, password: 'enc:v1:bbb' }
  const data = redactAuditData('settings.mail.updated', auditChanges(before, after))
  assert.deepEqual(data.changed, ['host', 'password'])
  assert.deepEqual(data.before, { host: 'smtp.old.example.com' })
  assert.deepEqual(data.after, { host: 'smtp.example.com' })
  assert.ok(!JSON.stringify(data).includes('enc:v1'))
})

test('drops details a caller passes that the action does not allow', () => {
  const data = redactAuditData('token.created', { name: 'CI', scopes: ['tickets:read'], token: 'tkp_secret', keyHash: 'abc' })
  assert.deepEqual(data, { name: 'CI', scopes: ['tickets:read'] })
})

test('an action with no allowed fields keeps nothing but changed names', () => {
  const data = redactAuditData('webhook.secret_rotated', { secret: 'whsec_x', changed: ['secret'], before: { secret: 'a' }, after: { secret: 'b' } })
  assert.deepEqual(data, { changed: ['secret'] })
})

test('unknown actions keep nothing but changed names', () => {
  assert.deepEqual(redactAuditData('something.else', { password: 'x', changed: ['password'] }), { changed: ['password'] })
})

test('nested settings are compared field by field, and a parent field allows its children', () => {
  const changes = auditChanges({ features: { triage: false, writing: true }, apiKey: null }, { features: { triage: true, writing: true }, apiKey: 'enc:v1:key' })
  assert.deepEqual(changes.changed, ['features.triage', 'apiKey'])
  const data = redactAuditData('settings.ai.updated', changes)
  assert.deepEqual(data.before, { 'features.triage': false })
  assert.deepEqual(data.after, { 'features.triage': true })
})

test('no changes give an empty list', () => {
  assert.deepEqual(auditChanges({ a: 1, b: [1, 2] }, { a: 1, b: [1, 2] }).changed, [])
})

test('long values are cut short', () => {
  const data = redactAuditData('settings.ai.updated', { after: { 'triage.guide': 'x'.repeat(2000) } })
  assert.equal((data.after!['triage.guide'] as string).length, 501)
})

test('no allowlist names a secret-looking field', () => {
  const risky = /secret|password|token|key$|apikey|privatekey|headers|url$|config/i
  for (const [action, meta] of Object.entries(AUDIT_ACTIONS)) {
    for (const field of meta.fields) {
      if (field === 'manifestUrl' || field === 'htmlUrl' || field === 'baseUrl' || field === 'siteKey') continue // public addresses and keys
      assert.ok(!risky.test(field), `${action} allows ${field}`)
    }
  }
})

test('every action belongs to an area, and areas stay under D1’s bound-parameter limit', () => {
  for (const area of AUDIT_AREAS) assert.ok(auditActionsIn(area).length < 100)
  assert.equal(AUDIT_AREAS.reduce((n, area) => n + auditActionsIn(area).length, 0), Object.keys(AUDIT_ACTIONS).length)
})
