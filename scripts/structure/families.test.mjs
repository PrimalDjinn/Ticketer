import assert from 'node:assert/strict'
import test from 'node:test'
import { compareWithBaseline, familyKey, findFamilies, matchesPathPattern, parseConfig, words } from './families.mjs'

test('splits kebab, snake, Pascal and camel case names', () => {
  assert.deepEqual(words('ticket-labels'), ['ticket', 'labels'])
  assert.deepEqual(words('ticket_labels'), ['ticket', 'labels'])
  assert.deepEqual(words('TicketLabels'), ['ticket', 'labels'])
  assert.deepEqual(words('useTicketLabels'), ['use', 'ticket', 'labels'])
  assert.deepEqual(words('HTMLParser'), ['html', 'parser'])
})

test('three modules with a one-word prefix form a family; two do not', () => {
  assert.equal(findFamilies(['src/ticket-labels.ts', 'src/ticket-links.ts', 'src/ticket-merge.ts']).length, 1)
  assert.deepEqual(findFamilies(['src/ticket-labels.ts', 'src/ticket-links.ts']), [])
})

test('two modules with a compound prefix form a family', () => {
  const [family] = findFamilies(['src/ticket-link-github.ts', 'src/ticket-link-jira.ts', 'src/other.ts'])
  assert.equal(family?.prefix, 'ticket-link')
  assert.deepEqual(family?.members, ['ticket-link-github', 'ticket-link-jira'])
})

test('composables are grouped by what follows use', () => {
  const [family] = findFamilies([
    'app/composables/useTaskA.ts',
    'app/composables/useTaskB.ts',
    'app/composables/taskC.ts',
  ])
  assert.equal(family?.prefix, 'task')
})

test('tests and variants of one module count once', () => {
  assert.deepEqual(
    findFamilies([
      'src/ticket-labels.ts',
      'src/ticket-labels.test.ts',
      'src/ticket-labels.client.ts',
      'src/ticket-links.ts',
    ]),
    [],
  )
})

test('sibling folders form families too', () => {
  const [family] = findFamilies(['apps/chat-api/index.ts', 'apps/chat-web/index.ts', 'apps/chat-worker/index.ts'])
  assert.equal(family?.directory, 'apps')
  assert.equal(family?.prefix, 'chat')
})

test('inside a folder, repeating its name is redundant; plain names are fine', () => {
  const [family] = findFamilies(['server/tickets/ticket-merge.ts'])
  assert.equal(family?.redundant, true)
  assert.equal(family?.prefix, 'ticket')
  assert.deepEqual(findFamilies(['server/ticket/merge.ts', 'server/ticket/labels.ts', 'server/ticket/links.ts']), [])
})

test('only source files count', () => {
  assert.deepEqual(findFamilies(['assets/ticket-a.png', 'assets/ticket-b.png', 'assets/ticket-c.png']), [])
})

test('configured entrypoints and ignored folders are skipped, with their reasons', () => {
  const config = parseConfig({
    ignoredDirectorySegments: [{ segment: 'migrations', reason: 'generated' }],
    filenameEntrypoints: [{ pattern: 'server/api/**', reason: 'URLs' }],
    ignoredMembers: [{ directory: 'src', members: ['ticket-c'], reason: 'contract' }],
  })
  assert.deepEqual(
    findFamilies(['server/api/ticket-a.ts', 'server/api/ticket-b.ts', 'server/api/ticket-c.ts'], config),
    [],
  )
  assert.deepEqual(
    findFamilies(['db/migrations/0001_a.sql', 'db/migrations/0001-x-a.ts', 'db/migrations/0001-x-b.ts'], config),
    [],
  )
  assert.deepEqual(findFamilies(['src/ticket-a.ts', 'src/ticket-b.ts', 'src/ticket-c.ts'], config), [])
})

test('the config needs a reason for every entry and rejects unknown fields', () => {
  assert.throws(() => parseConfig({ filenameEntrypoints: [{ pattern: 'a/**' }] }), /needs a reason/)
  assert.throws(() => parseConfig({ typo: [] }), /unknown field typo/)
})

test('whole-segment wildcards', () => {
  assert.ok(matchesPathPattern('apps/web/server/api/tickets/index.get.ts', 'apps/*/server/api/**'))
  assert.ok(!matchesPathPattern('apps/web/server/utils/a.ts', 'apps/*/server/api/**'))
  assert.ok(matchesPathPattern('a/b', 'a/**/b'))
})

test('the baseline grandfathers a family until a module joins it', () => {
  const before = findFamilies(['src/ticket-a.ts', 'src/ticket-b.ts', 'src/ticket-c.ts'])
  const baseline = Object.fromEntries(before.map((family) => [familyKey(family), family.members]))
  assert.deepEqual(compareWithBaseline(before, baseline), { fresh: [], stale: [] })

  const grown = findFamilies(['src/ticket-a.ts', 'src/ticket-b.ts', 'src/ticket-c.ts', 'src/ticket-d.ts'])
  const { fresh } = compareWithBaseline(grown, baseline)
  assert.deepEqual(fresh[0]?.added, ['ticket-d'])

  const fixed = findFamilies(['src/ticket/a.ts', 'src/ticket/b.ts', 'src/ticket/c.ts'])
  assert.deepEqual(compareWithBaseline(fixed, baseline), { fresh: [], stale: ['src: ticket'] })
})
