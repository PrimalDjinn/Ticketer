import type { H3Event } from 'h3'
import { asc, desc, eq } from 'drizzle-orm'
import { blob } from 'hub:blob'
import { ulid } from 'ulid'
import { db, schema } from 'hub:db'

/**
 * The chain from support to engineering: a conversation becomes a ticket, a ticket becomes tasks. These helpers copy
 * history along the chain when one is made, carry later ticket comments to the conversation and tasks (and task
 * comments to the ticket), and tell a task where it came from.
 *
 * A copy records where it came from (`comments.sourceTaskCommentId`, `taskComments.sourceCommentId`), so it is labelled
 * "from task WEB-12" / "from ticket #REF" for the team, and is never carried back to where it came from.
 *
 * Nothing copied here is pushed to GitHub: copied rows are inserted directly, never through `pushComment`.
 */

type AttachmentRow = typeof schema.attachments.$inferSelect
type TicketRow = typeof schema.tickets.$inferSelect
type CommentRow = typeof schema.comments.$inferSelect
type Owner = { ticketId: number } | { commentId: number } | { taskCommentId: number } | { conversationMessageId: number }

/** Copies stored files to a new owner (a new blob each, so deleting one copy never removes the other). */
async function copyAttachments(files: AttachmentRow[], folder: string, owner: Owner) {
  const stored: (typeof schema.attachments.$inferInsert)[] = []
  for (const file of files) {
    const data = await blob.get(file.pathname).catch(() => null)
    if (!data) continue
    const pathname = await putBlob(`${folder}/${ulid()}-${file.pathname.slice(file.pathname.lastIndexOf('/') + 1).replace(/^[0-9A-Z]{26}-/, '')}`, data, { contentType: file.contentType })
    stored.push({ pathname, name: file.name, contentType: file.contentType, size: file.size, uploaderId: file.uploaderId, ...owner })
  }
  if (stored.length) {
    await db.insert(schema.attachments).values(stored)
    // Copies count towards a managed plan's storage, but are never refused: they carry history people already have.
    await addStorageUsage(stored.reduce((n, s) => n + (s.size ?? 0), 0))
  }
}

async function filesBy(column: 'commentId' | 'taskCommentId' | 'conversationMessageId', ids: number[]) {
  const map = new Map<number, AttachmentRow[]>()
  if (!ids.length) return map
  for (const row of await db.select().from(schema.attachments).where(inList(schema.attachments[column], ids))) {
    const key = row[column]!
    map.set(key, [...(map.get(key) ?? []), row])
  }
  return map
}

/**
 * Conversation → ticket: every message except `skipId` (the one used as the description) becomes a comment with its
 * author, time and files. Internal notes stay internal notes, and are only copied when `includeNotes` is set.
 */
export async function copyConversationToTicket(conversationId: number, ticket: TicketRow, opts: { includeNotes: boolean; skipId?: number }) {
  const m = schema.conversationMessages
  const all = await db.select().from(m).where(eq(m.conversationId, conversationId)).orderBy(asc(m.createdAt), asc(m.id))
  const rows = all.filter((row) => row.id !== opts.skipId && (opts.includeNotes || !row.internal))
  const files = await filesBy('conversationMessageId', [...rows.map((r) => r.id), ...(opts.skipId ? [opts.skipId] : [])])
  // The description's files belong to the ticket itself.
  if (opts.skipId) await copyAttachments(files.get(opts.skipId) ?? [], `tickets/${ticket.reference}`, { ticketId: ticket.id })
  for (const row of rows) {
    const attached = files.get(row.id) ?? []
    if (!row.body.trim() && !attached.length) continue
    const [comment] = await db
      .insert(schema.comments)
      .values({ ticketId: ticket.id, authorId: row.authorId, body: row.body, internal: row.internal, createdAt: row.createdAt })
      .returning()
    await copyAttachments(attached, `tickets/${ticket.reference}/comments/${comment!.id}`, { commentId: comment!.id })
  }
  return rows.length
}

/** Ticket → task: the ticket's comments (and, with `includeNotes`, its internal notes) become task comments, threads kept. */
export async function copyTicketToTask(ticketId: number, task: { id: number; number: number }, projectKey: string, opts: { includeNotes: boolean }) {
  const c = schema.comments
  const all = await db.select().from(c).where(eq(c.ticketId, ticketId)).orderBy(asc(c.createdAt), asc(c.id))
  // A reply under an internal note is part of that note's thread, so it goes (or stays) with it.
  const rows = opts.includeNotes ? all : visibleComments(all)
  const files = await filesBy('commentId', rows.map((r) => r.id))
  const copied = new Map<number, number>()
  for (const row of rows) {
    const attached = files.get(row.id) ?? []
    if (!row.body.trim() && !attached.length) continue
    const [comment] = await db
      .insert(schema.taskComments)
      .values({
        taskId: task.id,
        parentId: row.parentId ? (copied.get(row.parentId) ?? null) : null,
        authorId: row.authorId,
        body: row.body,
        internal: row.internal,
        createdAt: row.createdAt,
        sourceCommentId: row.id,
      })
      .returning()
    copied.set(row.id, comment!.id)
    await copyAttachments(attached, `projects/${projectKey}/${task.number}/comments/${comment!.id}`, { taskCommentId: comment!.id })
  }
  return copied.size
}

/** Where a task came from: its ticket and the conversation that ticket was opened from. */
export async function taskSupport(ticketId: number | null): Promise<TaskSupportDTO | null> {
  if (!ticketId) return null
  const ticket = await db.query.tickets.findFirst({ where: eq(schema.tickets.id, ticketId) })
  if (!ticket) return null
  const [conversation] = await db
    .select({ id: schema.conversations.id, status: schema.conversations.status, customerName: schema.users.name })
    .from(schema.conversations)
    .innerJoin(schema.users, eq(schema.users.id, schema.conversations.customerId))
    .where(eq(schema.conversations.ticketId, ticketId))
    .orderBy(desc(schema.conversations.id))
    .limit(1)
  return {
    ticket: { id: ticket.id, reference: ticket.reference, title: ticketTitle(ticket), status: ticket.status },
    conversation: conversation ? { ...conversation, customerName: conversation.customerName ?? 'Guest' } : null,
  }
}

/** What a ticket comment can also be posted to. */
export async function ticketMirrorTargets(ticketId: number) {
  const [conversations, tasks] = await Promise.all([
    db.select().from(schema.conversations).where(eq(schema.conversations.ticketId, ticketId)),
    db
      .select({ id: schema.tasks.id, number: schema.tasks.number, key: schema.projects.key, title: schema.tasks.title })
      .from(schema.tasks)
      .innerJoin(schema.projects, eq(schema.projects.id, schema.tasks.projectId))
      .where(eq(schema.tasks.ticketId, ticketId)),
  ])
  return { conversations, tasks }
}

/**
 * Carries a new ticket comment to the conversation the ticket came from (a reply as a reply, an internal note as an
 * internal note) and to the tasks made from it (internal notes marked internal). The files go along as copies.
 *
 * People who were already told about the ticket comment (`notified`) aren't told again.
 */
export async function mirrorTicketComment(
  event: H3Event,
  input: { ticket: TicketRow; comment: CommentRow; author: { id: string; name: string }; toConversation: boolean; toTasks: boolean; notified: string[] },
) {
  const { ticket, comment, author } = input
  if (!input.toConversation && !input.toTasks) return
  const targets = await ticketMirrorTargets(ticket.id)
  const files = (await filesBy('commentId', [comment.id])).get(comment.id) ?? []

  if (input.toConversation) {
    for (const row of targets.conversations) {
      const { message, dto } = await addConversationMessage(row, { authorId: author.id, body: comment.body, internal: comment.internal, files: [], uploaderId: author.id })
      await copyAttachments(files, `conversations/${row.id}`, { conversationMessageId: message.id })
      // Re-read so the message carries its copied files.
      const [withFiles] = files.length ? await toConversationMessageDTOs([message], new Map([[row.id, row.customerId]])) : [dto]
      const updated = comment.internal
        ? row
        : (await db.update(schema.conversations).set({ lastMessageAt: message.createdAt }).where(eq(schema.conversations.id, row.id)).returning())[0]!
      broadcastConversationMessage(event, updated, withFiles!)
      await markConversationRead(event, updated, author.id, new Date(message.createdAt), { tellCustomer: !comment.internal })
      await broadcastConversation(event, updated)
    }
  }

  if (input.toTasks) {
    const ref = shortTicketRef(ticket.reference)
    // A comment posted here from a task is already on that task.
    const origin = comment.sourceTaskCommentId
      ? await db.query.taskComments.findFirst({ where: eq(schema.taskComments.id, comment.sourceTaskCommentId), columns: { taskId: true } })
      : undefined
    for (const task of tasksToMirror(targets.tasks, origin?.taskId)) {
      const [row] = await db
        .insert(schema.taskComments)
        .values({ taskId: task.id, authorId: author.id, body: comment.body, internal: comment.internal, sourceCommentId: comment.id })
        .returning()
      await copyAttachments(files, `projects/${task.key}/${task.number}/comments/${row!.id}`, { taskCommentId: row!.id })
      const [dto] = await toTaskCommentDTOs([row!])
      publishTask(event, { type: 'task.comment.created', body: { ...dto!, taskId: task.id } })
      const taskRef = `${task.key}-${task.number}`
      await notifyTaskFollowers(
        event,
        task.id,
        author.id,
        { type: 'comment', message: `${author.name} ${comment.internal ? 'added an internal note' : 'replied'} on ticket #${ref}, linked to ${taskRef}: ${task.title}`, link: `/projects/${task.key}/${task.number}#comment-${row!.id}` },
        input.notified,
      )
    }
  }
}

/**
 * Task → ticket: posts a new task comment on the task's ticket as an internal note or a reply, with its files, then
 * (a reply only) in the support conversation the ticket came from. It is announced like any ticket comment (a reply
 * moves the status along and reaches the reporter and followers), except to people already told on the task (`notified`).
 * It is never carried back to the task, nor on to the ticket's other tasks.
 */
export async function postTaskCommentToTicket(
  event: H3Event,
  input: {
    ticket: TicketRow
    taskComment: typeof schema.taskComments.$inferSelect
    author: TicketViewer & { name: string }
    internal: boolean
    toConversation: boolean
    mentions: string[]
    notified: string[]
  },
) {
  const { ticket, taskComment, author } = input
  const [comment] = await db
    .insert(schema.comments)
    .values({ ticketId: ticket.id, authorId: author.id, body: taskComment.body, internal: input.internal, sourceTaskCommentId: taskComment.id })
    .returning()
  const files = (await filesBy('taskCommentId', [taskComment.id])).get(taskComment.id) ?? []
  await copyAttachments(files, `tickets/${ticket.reference}/comments/${comment!.id}`, { commentId: comment!.id })
  await watchTicket(ticket.id, author.id)
  const { mentioned, audience } = await announceTicketComment(event, { ticket, comment: comment!, author, mentions: input.mentions, skip: input.notified })
  if (input.toConversation && !comment!.internal) {
    await mirrorTicketComment(event, { ticket, comment: comment!, author, toConversation: true, toTasks: false, notified: [...input.notified, ...mentioned, ...audience] })
  }
  return comment!
}

/** "From task WEB-12" for ticket comments posted from a task, by task comment ID. */
export async function taskCommentOrigins(ids: (number | null)[]) {
  const map = new Map<number, NonNullable<CommentDTO['origin']>>()
  const wanted = [...new Set(ids.filter((id): id is number => !!id))]
  if (!wanted.length) return map
  const rows = await db
    .select({ id: schema.taskComments.id, number: schema.tasks.number, key: schema.projects.key })
    .from(schema.taskComments)
    .innerJoin(schema.tasks, eq(schema.tasks.id, schema.taskComments.taskId))
    .innerJoin(schema.projects, eq(schema.projects.id, schema.tasks.projectId))
    .where(inList(schema.taskComments.id, wanted))
  for (const row of rows) map.set(row.id, { type: 'task', ref: `${row.key}-${row.number}`, link: `/projects/${row.key}/${row.number}#comment-${row.id}` })
  return map
}

/** "From ticket #REF" for task comments carried over from a ticket, by ticket comment ID. */
export async function ticketCommentOrigins(ids: (number | null)[]) {
  const map = new Map<number, NonNullable<CommentDTO['origin']>>()
  const wanted = [...new Set(ids.filter((id): id is number => !!id))]
  if (!wanted.length) return map
  const rows = await db
    .select({ id: schema.comments.id, ticketId: schema.tickets.id, reference: schema.tickets.reference })
    .from(schema.comments)
    .innerJoin(schema.tickets, eq(schema.tickets.id, schema.comments.ticketId))
    .where(inList(schema.comments.id, wanted))
  for (const row of rows) map.set(row.id, { type: 'ticket', ref: `#${shortTicketRef(row.reference)}`, link: ticketLink({ id: row.ticketId }, row.id) })
  return map
}
