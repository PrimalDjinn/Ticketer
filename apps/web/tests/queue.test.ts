import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  addDays,
  compareNeedsYou,
  comparePages,
  foldMentions,
  subjectOf,
  taskBucket,
  type QueueOrderable,
} from '../shared/utils/queue.ts'

test('needs you: Emergency, then Urgent tickets, then the longest waiting, then by key', () => {
  const items: QueueOrderable[] = [
    { key: 'task:WEB/1', kind: 'task', waitingSince: 100 },
    { key: 'chat:2', kind: 'chat', waitingSince: 50 },
    { key: 'ticket:9', kind: 'ticket', urgency: 'Urgent', waitingSince: 300 },
    { key: 'ticket:3', kind: 'ticket', urgency: 'Emergency', waitingSince: 900 },
    { key: 'mention:7', kind: 'mention', waitingSince: 50 },
  ]
  assert.deepEqual(
    [...items].sort(compareNeedsYou).map((x) => x.key),
    ['ticket:3', 'ticket:9', 'chat:2', 'mention:7', 'task:WEB/1'],
  )
  // The same input in another order gives the same result.
  assert.deepEqual(
    [...items]
      .reverse()
      .sort(compareNeedsYou)
      .map((x) => x.key),
    [...items].sort(compareNeedsYou).map((x) => x.key),
  )
})

test('pages: critical first, then the ones that paged you, then the oldest, then by id', () => {
  const pages = [
    { id: 'pg_b', severity: 'urgent' as const, pagedYou: true, createdAt: 1 },
    { id: 'pg_c', severity: 'critical' as const, pagedYou: false, createdAt: 1 },
    { id: 'pg_d', severity: 'critical' as const, pagedYou: true, createdAt: 5 },
    { id: 'pg_a', severity: 'critical' as const, pagedYou: false, createdAt: 1 },
  ]
  assert.deepEqual(
    pages.sort(comparePages).map((p) => p.id),
    ['pg_d', 'pg_a', 'pg_c', 'pg_b'],
  )
})

test('a link names its subject', () => {
  assert.equal(subjectOf('/tickets/12#comment-3'), 'ticket:12')
  assert.equal(subjectOf('/tickets/12'), 'ticket:12')
  assert.equal(subjectOf('/projects/web/3#comment-9'), 'task:WEB/3')
  assert.equal(subjectOf('/conversations?c=4'), 'chat:4')
  assert.equal(subjectOf('/projects/WEB'), null)
  assert.equal(subjectOf('/monitoring'), null)
  assert.equal(subjectOf(null), null)
})

test('mentions fold into the row they are about, and into one row per other subject', () => {
  const mentions = [
    { id: 1, link: '/tickets/12#comment-1', createdAt: 10 },
    { id: 2, link: '/tickets/12#comment-2', createdAt: 20 },
    { id: 3, link: '/tickets/40#comment-5', createdAt: 30 },
    { id: 4, link: '/tickets/40#comment-6', createdAt: 25 },
    { id: 5, link: null, createdAt: 5 },
  ]
  const { marked, rows } = foldMentions(new Set(['ticket:12']), mentions)
  assert.equal(marked.get('ticket:12'), 2)
  assert.deepEqual(
    rows.map((r) => [r.mention.id, r.subject, r.count]),
    [
      [5, null, 1],
      [4, 'ticket:40', 2],
    ],
  )
})

test('tasks: due today or overdue need you, the next 7 days come up, undated and later ones are neither', () => {
  const today = '2026-12-11'
  assert.equal(addDays(today, 7), '2026-12-18')
  assert.equal(taskBucket('2026-12-01', today), 'needsYou')
  assert.equal(taskBucket(today, today), 'needsYou')
  assert.equal(taskBucket('2026-12-12', today), 'comingUp')
  assert.equal(taskBucket('2026-12-18', today), 'comingUp')
  assert.equal(taskBucket('2026-12-19', today), null)
  assert.equal(taskBucket(null, today), null)
})
