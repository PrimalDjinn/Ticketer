import type { ApiScope } from './constants'

/**
 * Where a comment goes besides where it was written, along the support chain (conversation → ticket → task). Pure rules,
 * shared by the endpoints and the tests.
 */

export type TicketCommentKind = 'note' | 'reply'

export interface TaskToTicketRequest {
  /** Also post the task comment on the ticket the task was made from. */
  toTicket: boolean
  /** As an internal note (the team only) or as a reply (people outside the team see it). */
  ticketAs: TicketCommentKind
  /** A reply also goes to the support conversation the ticket came from. */
  toConversation: boolean
  /** The task comment is internal (carried over from a ticket note, or a reply under one). */
  internal: boolean
  /** The task comment is a reply inside a thread. */
  inThread: boolean
  /** The task has a linked ticket, and that ticket a conversation. */
  hasTicket: boolean
  hasConversation: boolean
}

export type TaskToTicketPlan =
  | { ok: true; ticket: null; conversation: false; scopes: [] }
  | { ok: true; ticket: { internal: boolean }; conversation: boolean; scopes: ApiScope[] }
  | { ok: false; message: string }

/**
 * Decides what a task comment also becomes on the ticket. An internal task comment only ever goes as an internal note,
 * only a reply goes to the conversation, and replies inside a thread stay on the task (as on the ticket side).
 */
export function planTaskCommentToTicket(req: TaskToTicketRequest): TaskToTicketPlan {
  if (!req.toTicket) {
    if (req.toConversation)
      return { ok: false, message: 'A task comment reaches the conversation through the ticket: also set toTicket' }
    return { ok: true, ticket: null, conversation: false, scopes: [] }
  }
  if (req.inThread) return { ok: false, message: 'Replies inside a thread stay on the task' }
  if (!req.hasTicket) return { ok: false, message: 'This task is not linked to a ticket' }
  if (req.internal && req.ticketAs === 'reply')
    return { ok: false, message: 'An internal comment can only go to the ticket as an internal note' }
  if (req.toConversation && req.ticketAs !== 'reply')
    return { ok: false, message: 'Only a reply goes to the conversation' }
  const note = req.ticketAs === 'note'
  const conversation = req.toConversation && req.hasConversation
  const scopes: ApiScope[] = ['tickets:write']
  if (note) scopes.push('notes:write')
  if (conversation) scopes.push('conversations:write')
  return { ok: true, ticket: { internal: note }, conversation, scopes }
}

/** The tasks a ticket comment is carried to: never back to the task it was posted from. */
export function tasksToMirror<T extends { id: number }>(tasks: T[], originTaskId: number | null | undefined) {
  return originTaskId ? tasks.filter((t) => t.id !== originTaskId) : tasks
}

/** A ticket comment as someone outside the team receives it: no other people's IDs, and nothing about tasks. */
export function commentForOutsider<T extends { authorId: string | null; origin?: unknown }>(
  comment: T,
  viewerId: string,
): T {
  return { ...comment, authorId: comment.authorId === viewerId ? viewerId : null, origin: null }
}
