import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

export const fields = z.object({
  body: z.string().trim().max(10_000).default(''),
  parentId: z.coerce.number().int().positive().optional(),
  mentions: z.array(z.string().max(64)).max(50).default([]),
  /** Internal note: only the team ever sees it. Staff only. */
  internal: z.stringbool().default(false),
  /** Staff only: also post it to the support conversation the ticket came from (a note stays a note). */
  toConversation: z.stringbool().default(false),
  /** Staff only: also post it to the tasks made from the ticket (a note is marked internal there). */
  toTasks: z.stringbool().default(false),
})

export default defineEventHandler(async (event) => {
  const user = await ticketViewer(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  const ticket = await loadTicketFor(user, id)
  if (!ticketAccess.reply(user, ticket)) {
    throw createError({ status: 403, message: isInternal(user) ? 'Viewers cannot reply on tickets' : 'You cannot reply on this ticket' })
  }
  await limitOutsidePosting(event, user, 'reply')
  const { files, text, form } = await readMultipart(event)
  const input = fields.parse({
    body: text('body'),
    parentId: text('parentId') || undefined,
    mentions: form.getAll('mentions'),
    internal: text('internal') || undefined,
    toConversation: text('toConversation') || undefined,
    toTasks: text('toTasks') || undefined,
  })
  const staff = ticketAccess.manage(user)
  if (input.internal && !staff) throw createError({ status: 403, message: 'Only the support team can write internal notes' })

  if (!input.body && !files.length) throw createError({ status: 400, message: 'Write a comment or attach a document' })
  let internal = input.internal
  if (input.parentId) {
    const thread = await db
      .select({ id: schema.comments.id, parentId: schema.comments.parentId, internal: schema.comments.internal })
      .from(schema.comments)
      .where(eq(schema.comments.ticketId, id))
    const parent = thread.find((c) => c.id === input.parentId)
    const parentHidden = !!parent && !visibleComments(thread).some((c) => c.id === parent.id)
    // People outside the team cannot see (or answer) internal notes; replies inside an internal thread stay internal.
    if (!parent || (parentHidden && !isInternal(user))) throw createError({ status: 400, message: 'The comment you replied to no longer exists' })
    if (parentHidden) internal = true
  }
  if (internal) requireApiScope(event, 'notes:write')
  if (staff && input.toConversation) requireApiScope(event, 'conversations:write')
  if (staff && input.toTasks) requireApiScope(event, 'tasks:write')

  const [comment] = await db
    .insert(schema.comments)
    .values({ ticketId: id, parentId: input.parentId ?? null, authorId: user.id, body: input.body, internal })
    .returning()
  try {
    await storeAttachments(`tickets/${ticket.reference}/comments/${comment!.id}`, files, { commentId: comment!.id }, user.id)
  } catch (error) {
    await db.delete(schema.comments).where(eq(schema.comments.id, comment!.id))
    throw error
  }
  // Replying follows the ticket (guests only ever reply on their own tickets, which they already follow).
  await watchTicket(id, user.id)

  const outside = !isInternal(user)
  if (!internal) {
    // Replies move work along. The team answering an Open ticket makes it Pending (waiting on the reporter); someone
    // outside the team answering a ticket that isn't Open, or the reporter answering a finished one, makes it Open
    // again, so it shows up as needing the team instead of sitting in Pending or Resolved.
    const finished = ticket.status === 'Resolved' || ticket.status === 'Closed'
    const status: TicketStatus | null =
      (outside && ticket.status !== 'Open') || (ticket.creatorId === user.id && finished) ? 'Open'
      : staff && ticket.status === 'Open' ? 'Pending'
      : null
    const [updated] = await db
      .update(schema.tickets)
      .set(status ? { status, updatedAt: new Date(), resolvedAt: null } : { updatedAt: new Date() })
      .where(eq(schema.tickets.id, id))
      .returning()
    await broadcastTicket(event, updated!, 'ticket.updated')
  }
  await broadcastComment(event, ticket, comment!)

  // Mentions only reach people who can read this comment: the team for internal notes; for public replies also the
  // reporter and followers who can see the ticket.
  const followers = await ticketFollowers(ticket)
  const readers = new Set(internal ? followers.internal : followers.all)
  const team = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.isGuest, false), inArray(schema.users.role, [...INTERNAL_ROLES])))
  for (const person of team) readers.add(person.id)
  if (!internal && ticket.creatorId) readers.add(ticket.creatorId)
  const mentioned = await withoutSuspended([...new Set(input.mentions)].filter((uid) => readers.has(uid) && uid !== user.id))

  const link = ticketLink(ticket, comment!.id)
  const title = quotedTitle(ticket)
  // Everyone told below can read this comment (internal notes reach the team only), so phones may show its first line.
  const firstLine = plainFirstLine(input.body)
  await notify(event, mentioned, {
    type: 'mention',
    message: internal ? `${user.name} mentioned you in an internal note on ${title}` : `${user.name} mentioned you on ${title}`,
    link,
    firstLine,
  })
  const audience = (internal ? followers.internal : followers.all).filter((uid) => uid !== user.id && !mentioned.includes(uid))
  const verb = internal ? 'added an internal note on' : 'replied on'
  const yours = audience.filter((uid) => uid === ticket.creatorId)
  await notify(event, yours, { type: 'comment', message: `${user.name} ${verb} your ticket ${title}`, link, firstLine })
  await notify(event, audience.filter((uid) => uid !== ticket.creatorId), { type: 'comment', message: `${user.name} ${verb} ${title}`, link, firstLine })
  // Nobody on the team may follow an unassigned ticket, so the reporter's reply goes to the whole team. Other people's
  // replies on a public issue ("me too") reach its followers only.
  if (outside && !ticket.assigneeId && ticket.creatorId === user.id) {
    const told = new Set([user.id, ...mentioned, ...audience])
    await notify(event, (await staffIds()).filter((uid) => !told.has(uid)), { type: 'comment', message: `${user.name} replied on unassigned ticket ${title}`, link, firstLine })
  }

  if (staff && (input.toConversation || input.toTasks)) {
    await mirrorTicketComment(event, { ticket, comment: comment!, author: user, toConversation: input.toConversation, toTasks: input.toTasks, notified: [...mentioned, ...audience] })
  }

  // The team (not apps, so agents can't set each other off) can start agents by mentioning them, and answer their questions.
  if (isInternal(user) && !event.context.apiAppId) {
    await startAgentSessions(event, { subject: { type: 'ticket', id }, userIds: mentioned, trigger: 'mentioned', by: user, prompt: input.body, internal: input.internal })
    await promptWaitingAgents(event, { type: 'ticket', id }, user, input.body, mentioned, input.internal)
  }

  const [dto] = await toCommentDTOs([comment!], user)
  return dto
})
