import assert from 'node:assert/strict'
import { test } from 'vitest'
import { commentThreadIds } from '../app/utils/comments.ts'

test('a thread is the comment and every reply below it, in any order', () => {
  const list = [
    { id: 1, parentId: null },
    { id: 4, parentId: 3 }, // listed before its parent
    { id: 2, parentId: 1 },
    { id: 3, parentId: 2 },
    { id: 5, parentId: null },
    { id: 6, parentId: 5 },
  ]
  assert.deepEqual([...commentThreadIds(list, 1)].sort(), [1, 2, 3, 4])
  assert.deepEqual([...commentThreadIds(list, 3)].sort(), [3, 4])
  assert.deepEqual([...commentThreadIds(list, 6)], [6])
})
