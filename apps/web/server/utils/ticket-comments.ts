import type { H3Event } from 'h3'
import { and, eq, inArray } from 'drizzle-orm'
import { db, schema } from 'hub:db'

type TicketRow = typeof schema.tickets.$inferSelect
type CommentRow = typeof schema.comments.$inferSelect

/**
 * What follows a new ticket comment, wherever it was written (on the ticket, or on a task and posted to the ticket):
 * a reply moves the ticket's status along, everyone with the ticket open sees the comment, and the people who can read
 * it are told. `skip` are people already told about it elsewhere (on the task it came from). Returns who was told.
 */
export async function announceTicketComment(
  event: H3Event,
  input: {
    ticket: TicketRow
    comment: CommentRow
    author: TicketViewer & { name: string }
    mentions: string[]
    skip?: string[]
  },
) {
  const { ticket, comment, author } = input
  const internal = comment.internal
  const outside = !isInternal(author)
  const staff = ticketAccess.manage(author)
  const skip = new Set([author.id, ...(input.skip ?? [])])

  if (!internal) {
    // Replies move work along. The team answering an Open ticket makes it Pending (waiting on the reporter); someone
    // outside the team answering a ticket that isn't Open, or the reporter answering a finished one, makes it Open
    // again, so it shows up as needing the team instead of sitting in Pending or Resolved.
    const finished = ticket.status === 'Resolved' || ticket.status === 'Closed'
    const status: TicketStatus | null =
      (outside && ticket.status !== 'Open') || (ticket.creatorId === author.id && finished)
        ? 'Open'
        : staff && ticket.status === 'Open'
          ? 'Pending'
          : null
    const [updated] = await db
      .update(schema.tickets)
      .set(status ? { status, updatedAt: new Date(), resolvedAt: null } : { updatedAt: new Date() })
      .where(eq(schema.tickets.id, ticket.id))
      .returning()
    await broadcastTicket(event, updated!, 'ticket.updated')
  }
  await broadcastComment(event, ticket, comment)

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
  const mentioned = await withoutSuspended(
    [...new Set(input.mentions)].filter((uid) => readers.has(uid) && !skip.has(uid)),
  )

  const link = ticketLink(ticket, comment.id)
  const title = quotedTitle(ticket)
  // Everyone told below can read this comment (internal notes reach the team only), so phones may show its first line.
  const firstLine = plainFirstLine(comment.body)
  await notify(event, mentioned, {
    type: 'mention',
    message: internal
      ? `${author.name} mentioned you in an internal note on ${title}`
      : `${author.name} mentioned you on ${title}`,
    link,
    firstLine,
  })
  const audience = (internal ? followers.internal : followers.all).filter(
    (uid) => !skip.has(uid) && !mentioned.includes(uid),
  )
  const verb = internal ? 'added an internal note on' : 'replied on'
  const yours = audience.filter((uid) => uid === ticket.creatorId)
  await notify(event, yours, {
    type: 'comment',
    message: `${author.name} ${verb} your ticket ${title}`,
    link,
    firstLine,
  })
  await notify(
    event,
    audience.filter((uid) => uid !== ticket.creatorId),
    { type: 'comment', message: `${author.name} ${verb} ${title}`, link, firstLine },
  )
  // Nobody on the team may follow an unassigned ticket, so the reporter's reply goes to the whole team. Other people's
  // replies on a public issue ("me too") reach its followers only.
  if (outside && !ticket.assigneeId && ticket.creatorId === author.id) {
    const told = new Set([author.id, ...mentioned, ...audience])
    await notify(
      event,
      (await staffIds()).filter((uid) => !told.has(uid)),
      { type: 'comment', message: `${author.name} replied on unassigned ticket ${title}`, link, firstLine },
    )
  }
  return { mentioned, audience }
}
