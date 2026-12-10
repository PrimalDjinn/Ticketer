import { and, asc, count, desc, eq, inArray, isNull } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * The dashboard, in one request: what needs the signed-in person now, what nobody has picked up, what waits on
 * someone else, and what's coming up, plus one line of numbers. Team only.
 */
export default defineEventHandler(async (event): Promise<QueueDTO> => {
  const user = await requireInternal(event)
  const t = schema.tickets
  const c = schema.conversations
  const now = Date.now()
  const today = new Date(now).toISOString().slice(0, 10)
  const week = new Date(now + 7 * 86_400_000).toISOString().slice(0, 10)

  const [myOpen, myPending, poolTickets, myChats, poolChats, myTaskRows, mentions, [openCount], [pendingCount], openChats, services, [poolCount]] = await Promise.all([
    db.select().from(t).where(and(eq(t.assigneeId, user.id), eq(t.status, 'Open'))).orderBy(asc(t.updatedAt)).limit(25),
    db.select().from(t).where(and(eq(t.assigneeId, user.id), eq(t.status, 'Pending'))).orderBy(desc(t.updatedAt)).limit(10),
    db.select().from(t).where(and(isNull(t.assigneeId), eq(t.status, 'Open'))).orderBy(asc(t.createdAt)).limit(10),
    db.select().from(c).where(and(eq(c.assigneeId, user.id), eq(c.status, 'open'))).orderBy(desc(c.lastMessageAt)).limit(15),
    db.select().from(c).where(and(isNull(c.assigneeId), eq(c.status, 'open'))).orderBy(asc(c.createdAt)).limit(10),
    db
      .select({ task: schema.tasks })
      .from(schema.tasks)
      .innerJoin(schema.projectStatuses, eq(schema.tasks.statusId, schema.projectStatuses.id))
      .where(and(eq(schema.tasks.assigneeId, user.id), eq(schema.projectStatuses.isDone, false)))
      .orderBy(asc(schema.tasks.dueDate), asc(schema.tasks.id))
      .limit(40),
    db
      .select()
      .from(schema.notifications)
      .where(and(eq(schema.notifications.userId, user.id), eq(schema.notifications.type, 'mention'), isNull(schema.notifications.readAt)))
      .orderBy(desc(schema.notifications.createdAt))
      .limit(10),
    db.select({ n: count() }).from(t).where(eq(t.status, 'Open')),
    db.select({ n: count() }).from(t).where(eq(t.status, 'Pending')),
    db.select({ id: c.id, assigneeId: c.assigneeId }).from(c).where(eq(c.status, 'open')),
    db.select({ name: schema.monitors.name, state: schema.monitors.state }).from(schema.monitors).where(eq(schema.monitors.enabled, true)),
    db.select({ n: count() }).from(t).where(and(isNull(t.assigneeId), eq(t.status, 'Open'))),
  ])

  const [names, chatUnread, chatDTOs, tasks] = await Promise.all([
    namesFor([...myOpen, ...myPending, ...poolTickets].map((r) => r.creatorId)),
    unreadCounts(openChats.map((r) => r.id), user.id, false),
    toConversationDTOs([...myChats, ...poolChats], { id: user.id, asCustomer: false }),
    toTaskDTOs(myTaskRows.map((r) => r.task)),
  ])
  const projects = tasks.length ? new Map((await db.select({ id: schema.projects.id, key: schema.projects.key }).from(schema.projects).where(inArray(schema.projects.id, [...new Set(tasks.map((x) => x.projectId))]))).map((p) => [p.id, p.key])) : new Map<number, string>()
  const chatsById = new Map(chatDTOs.map((d) => [d.id, d]))

  const ticketItem = (r: typeof myOpen[number], note: string): QueueItem => ({
    kind: 'ticket',
    key: `t${r.id}`,
    ref: `#${r.reference.slice(-8)}`,
    title: ticketTitle(r),
    to: `/tickets/${r.id}`,
    meta: `${(r.creatorId && names.get(r.creatorId)) || 'Someone'} · ${note}`,
    at: r.updatedAt ?? r.createdAt,
    urgent: r.urgency !== 'Default',
    status: r.status,
  })
  const chatItem = (id: number): QueueItem | null => {
    const d = chatsById.get(id)
    if (!d) return null
    return {
      kind: 'chat',
      key: `c${id}`,
      ref: 'Chat',
      title: d.subject || d.customer.name,
      to: `/conversations?c=${id}`,
      meta: d.preview ? `${d.preview.fromTeam ? `${d.preview.authorName}: ` : ''}${d.preview.body.slice(0, 90)}` : d.customer.name,
      at: d.lastMessageAt ?? d.createdAt,
      unread: chatUnread.get(id) ?? 0,
    }
  }
  const taskItem = (x: (typeof tasks)[number]): QueueItem => ({
    kind: 'task',
    key: `k${x.id}`,
    ref: x.ref,
    title: x.title,
    to: `/projects/${projects.get(x.projectId) ?? ''}/${x.number}`,
    meta: x.dueDate ? (x.dueDate < today ? `Overdue since ${x.dueDate}` : x.dueDate === today ? 'Due today' : `Due ${x.dueDate}`) : 'No due date',
    at: x.updatedAt ?? x.createdAt,
    due: x.dueDate,
    urgent: !!x.dueDate && x.dueDate <= today,
  })

  const overdueTasks = tasks.filter((x) => x.dueDate && x.dueDate <= today)
  const needsYou: QueueItem[] = [
    ...mentions.map((n): QueueItem => ({ kind: 'mention', key: `n${n.id}`, ref: '', title: n.message, to: n.link ?? '/notifications', meta: '', at: n.createdAt })),
    ...myChats.map((r) => chatItem(r.id)).filter((x): x is QueueItem => !!x && (x.unread ?? 0) > 0),
    ...overdueTasks.map(taskItem),
    ...myOpen.map((r) => ticketItem(r, 'waiting for your reply')),
  ]
  const upForGrabs: QueueItem[] = [...poolChats.map((r) => chatItem(r.id)).filter((x): x is QueueItem => !!x), ...poolTickets.map((r) => ticketItem(r, 'not picked up yet'))].sort(
    (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
  )
  const waiting: QueueItem[] = [
    ...myPending.map((r) => ticketItem(r, 'waiting on them')),
    ...myChats.map((r) => chatItem(r.id)).filter((x): x is QueueItem => !!x && !x.unread),
  ]
  const comingUp = tasks.filter((x) => !x.dueDate || (x.dueDate > today && x.dueDate <= week) || x.dueDate > week).filter((x) => !overdueTasks.includes(x)).slice(0, 10).map(taskItem)

  return {
    sections: { needsYou, upForGrabs, waiting, comingUp },
    stats: {
      open: openCount?.n ?? 0,
      pending: pendingCount?.n ?? 0,
      unassignedChats: openChats.filter((r) => !r.assigneeId).length,
      unassignedTickets: poolCount?.n ?? 0,
      unreadChats: [...chatUnread.values()].filter((n) => n > 0).length,
      servicesDown: services.filter((s) => s.state === 'down').map((s) => s.name),
    },
  }
})
