import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createClient } from '@libsql/client'
import { and, eq, getTableColumns } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/libsql'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { chunk, inChunks, inList, MAX_BOUND_PARAMS, notInList, rowsPerInsert } from '../server/utils/sql-lists.ts'

const items = sqliteTable('items', {
  id: integer('id').primaryKey(),
  owner: text('owner').notNull(),
  kind: text('kind').notNull().default('plain'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().$defaultFn(() => new Date()),
})

async function setup() {
  const db = drizzle(createClient({ url: ':memory:' }))
  await db.run('create table items (id integer primary key, owner text not null, kind text not null, created_at integer not null)')
  return db
}

test('chunk splits into slices of at most `size`', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
  assert.deepEqual(chunk([], 3), [])
  assert.throws(() => chunk([1], 0))
})

test('rowsPerInsert keeps rows × columns under the parameter limit', () => {
  const columns = Object.keys(getTableColumns(items)).length
  assert.ok(rowsPerInsert(items) * columns < MAX_BOUND_PARAMS)
  assert.ok(rowsPerInsert(items, 10) * columns + 10 < MAX_BOUND_PARAMS)
  assert.ok(rowsPerInsert(items) >= 1)
})

test('inList binds a single parameter however long the list is', async () => {
  const db = await setup()
  const ids = Array.from({ length: 500 }, (_, i) => i + 1)
  const query = db.select().from(items).where(and(inList(items.id, [...ids, ...ids]), eq(items.kind, 'plain'))).toSQL()
  assert.equal(query.params.length, 2)
})

test('inList, notInList and chunked inserts return the same rows as plain SQL would', async () => {
  const db = await setup()
  const rows = Array.from({ length: 300 }, (_, i) => ({ id: i + 1, owner: `user-${i % 7}` }))
  const inserted = await inChunks(rows, rowsPerInsert(items), (part) => {
    assert.ok(db.insert(items).values(part).toSQL().params.length <= MAX_BOUND_PARAMS)
    return db.insert(items).values(part).returning({ id: items.id })
  })
  assert.equal(inserted.length, 300)

  const wanted = rows.filter((r) => r.id % 2 === 0).map((r) => r.id)
  const even = await db.select({ id: items.id }).from(items).where(inList(items.id, wanted))
  assert.deepEqual(even.map((r) => r.id).sort((a, b) => a - b), wanted)

  const odd = await db.select({ id: items.id }).from(items).where(notInList(items.id, wanted))
  assert.equal(odd.length, 150)
  assert.ok(odd.every((r) => r.id % 2 === 1))

  // Text columns, duplicates and nullish values.
  const owners = await db.select({ id: items.id }).from(items).where(inList(items.owner, ['user-1', 'user-1', null, undefined]))
  assert.equal(owners.length, rows.filter((r) => r.owner === 'user-1').length)

  // Empty lists match nothing (IN) and everything (NOT IN), like inArray / notInArray.
  assert.equal((await db.select().from(items).where(inList(items.id, []))).length, 0)
  assert.equal((await db.select().from(items).where(notInList(items.id, []))).length, 300)
})
