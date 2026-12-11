import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  addDays,
  compareNeedsYou,
  taskBucket,
  homeTimeZone,
  homeZoneHint,
  zonedNow,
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

test('Home uses the chosen calendar zone, including opposite sides of midnight and DST', () => {
  const midnight = new Date('2026-12-11T01:30:00Z')
  assert.equal(zonedNow(midnight, homeTimeZone('Africa/Nairobi', 'America/Los_Angeles')).date, '2026-12-11')
  assert.equal(zonedNow(midnight, homeTimeZone(null, 'America/Los_Angeles')).date, '2026-12-10')
  assert.equal(taskBucket('2026-12-11', zonedNow(midnight, 'America/Los_Angeles').date), 'comingUp')
  assert.equal(taskBucket('2026-12-11', zonedNow(midnight, 'Africa/Nairobi').date), 'needsYou')
  for (const hint of ['Invalid/Zone', 'x'.repeat(65), {}, null]) assert.equal(homeTimeZone(null, hint), 'UTC')
  assert.equal(zonedNow(new Date('2026-03-08T09:59:00Z'), 'America/Los_Angeles').hour, 1)
  assert.equal(zonedNow(new Date('2026-03-08T10:00:00Z'), 'America/Los_Angeles').hour, 3)
  assert.equal(addDays('2026-03-08', 7), '2026-03-15')
})

test('cookie-free device time zone hints use the same calendar logic and never override the account', () => {
  const now = new Date('2026-12-11T01:30:00Z')
  const nairobi = homeZoneHint.parse('Africa/Nairobi')
  const california = homeZoneHint.parse('America/Los_Angeles')
  const east = zonedNow(now, homeTimeZone(null, undefined, nairobi)).date
  const west = zonedNow(now, homeTimeZone(null, undefined, california)).date
  assert.equal(east, '2026-12-11')
  assert.equal(west, '2026-12-10')
  assert.equal(taskBucket('2026-12-11', east), 'needsYou')
  assert.equal(taskBucket('2026-12-11', west), 'comingUp')
  assert.equal(homeTimeZone(nairobi, undefined, california), nairobi)
  assert.equal(homeTimeZone(null, california, nairobi), nairobi)
  assert.equal(homeZoneHint.safeParse('Invalid/Zone').success, false)
})
