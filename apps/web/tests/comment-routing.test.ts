import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  commentForOutsider,
  planTaskCommentToTicket,
  tasksToMirror,
  type TaskToTicketRequest,
} from '../shared/utils/comment-routing.ts'

const base: TaskToTicketRequest = {
  toTicket: true,
  ticketAs: 'note',
  toConversation: false,
  internal: false,
  inThread: false,
  hasTicket: true,
  hasConversation: true,
}

test('a task comment stays on the task unless asked', () => {
  assert.deepEqual(planTaskCommentToTicket({ ...base, toTicket: false }), {
    ok: true,
    ticket: null,
    conversation: false,
    scopes: [],
  })
  // The conversation is only reached through the ticket.
  assert.equal(planTaskCommentToTicket({ ...base, toTicket: false, toConversation: true }).ok, false)
})

test('a task comment goes to the ticket as an internal note by default', () => {
  assert.deepEqual(planTaskCommentToTicket(base), {
    ok: true,
    ticket: { internal: true },
    conversation: false,
    scopes: ['tickets:write', 'notes:write'],
  })
})

test('a reply goes to the ticket, and on to the conversation when asked and there is one', () => {
  assert.deepEqual(planTaskCommentToTicket({ ...base, ticketAs: 'reply' }), {
    ok: true,
    ticket: { internal: false },
    conversation: false,
    scopes: ['tickets:write'],
  })
  assert.deepEqual(planTaskCommentToTicket({ ...base, ticketAs: 'reply', toConversation: true }), {
    ok: true,
    ticket: { internal: false },
    conversation: true,
    scopes: ['tickets:write', 'conversations:write'],
  })
  // No conversation: the reply still reaches the ticket, and no conversation scope is needed.
  assert.deepEqual(
    planTaskCommentToTicket({ ...base, ticketAs: 'reply', toConversation: true, hasConversation: false }),
    {
      ok: true,
      ticket: { internal: false },
      conversation: false,
      scopes: ['tickets:write'],
    },
  )
})

test('only a reply goes to the conversation', () => {
  const plan = planTaskCommentToTicket({ ...base, ticketAs: 'note', toConversation: true })
  assert.equal(plan.ok, false)
})

test('an internal task comment can only go as an internal note', () => {
  const reply = planTaskCommentToTicket({ ...base, internal: true, ticketAs: 'reply' })
  assert.deepEqual(reply, { ok: false, message: 'An internal comment can only go to the ticket as an internal note' })
  assert.deepEqual(planTaskCommentToTicket({ ...base, internal: true }), {
    ok: true,
    ticket: { internal: true },
    conversation: false,
    scopes: ['tickets:write', 'notes:write'],
  })
})

test('replies inside a thread, and tasks without a ticket, stay on the task', () => {
  assert.equal(planTaskCommentToTicket({ ...base, inThread: true }).ok, false)
  assert.equal(planTaskCommentToTicket({ ...base, hasTicket: false }).ok, false)
})

test('a ticket comment posted from a task is never carried back to that task', () => {
  const tasks = [{ id: 1 }, { id: 2 }, { id: 3 }]
  assert.deepEqual(tasksToMirror(tasks, 2), [{ id: 1 }, { id: 3 }])
  assert.deepEqual(tasksToMirror(tasks, null), tasks)
  assert.deepEqual(tasksToMirror(tasks, undefined), tasks)
})

test('people outside the team never learn which task a comment came from, nor other people’s IDs', () => {
  const comment = {
    id: 9,
    authorId: 'staff-1',
    body: 'Fixed in the next release',
    origin: { type: 'task' as const, ref: 'WEB-12', link: '/projects/WEB/12#comment-4' },
  }
  const seen = commentForOutsider(comment, 'guest-1')
  assert.equal(seen.origin, null)
  assert.equal(seen.authorId, null)
  assert.equal(commentForOutsider({ ...comment, authorId: 'guest-1' }, 'guest-1').authorId, 'guest-1')
  // The original is left alone for the team's copy of the event.
  assert.equal(comment.origin.ref, 'WEB-12')
})
