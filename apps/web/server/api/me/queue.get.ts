import { and, asc, count, eq, gt, inArray, isNotNull, isNull, lte, ne, sql } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Rows per list on Home. */
const LIST = 25
/** Most subjects of one kind looked at; past this, a kind's total comes from a count and its order is approximate. */
const SCAN = 500

/**
 * Home for the team, in one request (docs/use/home.md). Team only: people outside the team and guests get a 404.
 *
 * - **Pages**: open (not acknowledged), every one, since anyone on the team can acknowledge; critical first, then the
 *   ones that paged this person, then the oldest.
 * - **Needs you**, one row per subject:
 *   - a chat assigned to you, open, whose customer wrote last (unanswered by the team; internal notes don't count);
 *   - a ticket assigned to you, Open, that's new (no public comment yet) or whose last public comment came from
 *     outside the team;
 *   - a task assigned to you, not done, due today or overdue;
 *   - an unread mention; one about a subject already listed marks that row instead.
 * - **Unassigned chats** (open, oldest first) and **Unassigned tickets** (Open; Emergency, Urgent, then oldest).
 * - **Waiting on others**: your Pending tickets, and your Open tickets and open chats where the team spoke last.
 * - **Coming up**: your tasks due in the next 7 days, after today. Undated tasks are on My tasks, not Home.
 * - **Setup**, for admins while a required step is left.
 *
 * Lists are capped at 25; `totals` are real. "Today" is the server's UTC date, as for task reminders.
 */
export default defineEventHandler(async (event): Promise<QueueDTO> => {
  const user = await requireInternal(event)
  const t = schema.tickets
  const c = schema.conversations
  const now = Date.now()
  const today = new Date(now).toISOString().slice(0, 10)
  const week = addDays(today, 7)
  const internalRoles = sql.raw(INTERNAL_ROLES.map((r) => `'${r}'`).join(', '))

  // Correlated subqueries name the outer columns in full: Drizzle leaves them unqualified inside a select, where SQLite
  // would read them as the inner table's own columns.
  const chatId = sql.raw('"conversations"."id"')
  const chatCustomer = sql.raw('"conversations"."customer_id"')
  const ticketId = sql.raw('"tickets"."id"')
  // A chat: when the customer's first message after the team's last public one came; null when the team spoke last.
  const chatWaiting = sql<number | null>`(select min(x.created_at) from conversation_messages x
    where x.conversation_id = ${chatId} and x.internal = 0 and x.author_id = ${chatCustomer}
      and x.id > coalesce((select max(y.id) from conversation_messages y
        where y.conversation_id = ${chatId} and y.internal = 0 and (y.author_id is null or y.author_id <> ${chatCustomer})), 0))`
  // A ticket: the team's last public comment, and the first public comment after it (from outside the team).
  const teamComment = sql`(select max(y.id) from comments y join users u on u.id = y.author_id
    where y.ticket_id = ${ticketId} and y.internal = 0 and u.is_guest = 0 and u.role in (${internalRoles}))`
  const ticketTeamReplied = sql<number | null>`${teamComment}`
  const ticketWaiting = sql<number | null>`(select min(x.created_at) from comments x
    where x.ticket_id = ${ticketId} and x.internal = 0 and x.id > coalesce(${teamComment}, 0))`
  const ticketReplier = sql<string | null>`(select x.author_id from comments x
    where x.ticket_id = ${ticketId} and x.internal = 0 order by x.id desc limit 1)`
  const ticketColumns = {
    id: t.id,
    reference: t.reference,
    title: t.title,
    info: t.info,
    urgency: t.urgency,
    status: t.status,
    creatorId: t.creatorId,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  }
  const urgencyTier = sql`case ${t.urgency} when 'Emergency' then 0 when 'Urgent' then 1 else 2 end`
  const openTasks = (where: ReturnType<typeof and>) =>
    db
      .select({ task: schema.tasks })
      .from(schema.tasks)
      .innerJoin(schema.projectStatuses, eq(schema.tasks.statusId, schema.projectStatuses.id))
      .where(
        and(
          eq(schema.tasks.assigneeId, user.id),
          eq(schema.projectStatuses.isDone, false),
          isNotNull(schema.tasks.dueDate),
          where,
        ),
      )
      .orderBy(asc(schema.tasks.dueDate), asc(schema.tasks.id))

  const [
    myChats,
    myOpenTickets,
    myPending,
    [pendingCount],
    poolChats,
    [poolChatCount],
    poolTickets,
    [poolTicketCount],
    dueTasks,
    soonTasks,
    [soonCount],
    mentions,
    [openCount],
    openPages,
    [openPageCount],
    down,
  ] = await Promise.all([
    db
      .select({ id: c.id, waiting: chatWaiting, lastMessageAt: c.lastMessageAt, createdAt: c.createdAt })
      .from(c)
      .where(and(eq(c.assigneeId, user.id), eq(c.status, 'open')))
      .limit(SCAN),
    db
      .select({ ...ticketColumns, waiting: ticketWaiting, teamReplied: ticketTeamReplied, replier: ticketReplier })
      .from(t)
      .where(and(eq(t.assigneeId, user.id), eq(t.status, 'Open')))
      .limit(SCAN),
    db
      .select(ticketColumns)
      .from(t)
      .where(and(eq(t.assigneeId, user.id), eq(t.status, 'Pending')))
      .orderBy(asc(t.updatedAt), asc(t.id))
      .limit(LIST),
    db
      .select({ n: count() })
      .from(t)
      .where(and(eq(t.assigneeId, user.id), eq(t.status, 'Pending'))),
    db
      .select()
      .from(c)
      .where(and(isNull(c.assigneeId), eq(c.status, 'open')))
      .orderBy(asc(c.createdAt), asc(c.id))
      .limit(LIST),
    db
      .select({ n: count() })
      .from(c)
      .where(and(isNull(c.assigneeId), eq(c.status, 'open'))),
    db
      .select(ticketColumns)
      .from(t)
      .where(and(isNull(t.assigneeId), eq(t.status, 'Open')))
      .orderBy(urgencyTier, asc(t.createdAt), asc(t.id))
      .limit(LIST),
    db
      .select({ n: count() })
      .from(t)
      .where(and(isNull(t.assigneeId), eq(t.status, 'Open'))),
    openTasks(lte(schema.tasks.dueDate, today)).limit(SCAN),
    openTasks(and(gt(schema.tasks.dueDate, today), lte(schema.tasks.dueDate, week))).limit(10),
    db
      .select({ n: count() })
      .from(schema.tasks)
      .innerJoin(schema.projectStatuses, eq(schema.tasks.statusId, schema.projectStatuses.id))
      .where(
        and(
          eq(schema.tasks.assigneeId, user.id),
          eq(schema.projectStatuses.isDone, false),
          gt(schema.tasks.dueDate, today),
          lte(schema.tasks.dueDate, week),
        ),
      ),
    db
      .select({
        id: schema.notifications.id,
        message: schema.notifications.message,
        link: schema.notifications.link,
        createdAt: schema.notifications.createdAt,
      })
      .from(schema.notifications)
      .where(
        and(
          eq(schema.notifications.userId, user.id),
          eq(schema.notifications.type, 'mention'),
          isNull(schema.notifications.readAt),
        ),
      )
      .limit(SCAN),
    db.select({ n: count() }).from(t).where(eq(t.status, 'Open')),
    db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.state, 'open'))
      .orderBy(asc(schema.pages.createdAt), asc(schema.pages.id))
      .limit(50),
    db.select({ n: count() }).from(schema.pages).where(eq(schema.pages.state, 'open')),
    db
      .select({ id: schema.monitors.id, name: schema.monitors.name })
      .from(schema.monitors)
      .where(and(eq(schema.monitors.enabled, true), eq(schema.monitors.state, 'down')))
      .orderBy(asc(schema.monitors.name), asc(schema.monitors.id)),
  ])

  // --- Needs you: what qualifies, as orderables --------------------------------------------------------------------
  const ms = (v: unknown) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(String(v)))
  const chatNeeds = myChats.filter((r) => r.waiting != null)
  const chatWaitingOnOthers = myChats.filter((r) => r.waiting == null)
  // New (no public comment), or a public comment from outside the team since the team's last.
  const ticketNeeds = myOpenTickets.filter((r) => r.waiting != null || r.teamReplied == null)
  const ticketWaitingOnOthers = myOpenTickets.filter((r) => r.waiting == null && r.teamReplied != null)
  const taskRows = dueTasks.map((r) => r.task)

  type Orderable = QueueOrderable & { build: () => QueueItem | null }
  const candidates: Orderable[] = []
  for (const r of chatNeeds)
    candidates.push({
      key: `chat:${r.id}`,
      kind: 'chat',
      waitingSince: ms(r.waiting),
      build: () => chatItem(r.id, 'waiting', r.waiting!),
    })
  for (const r of ticketNeeds)
    candidates.push({
      key: `ticket:${r.id}`,
      kind: 'ticket',
      urgency: r.urgency === 'Default' ? undefined : r.urgency,
      waitingSince: r.waiting != null ? ms(r.waiting) : ms(r.createdAt),
      build: () => ticketItem(r, r.waiting != null ? 'replied' : 'new', r.waiting ?? r.createdAt, r.replier),
    })
  const projectKeys = await projectKeysFor([...taskRows, ...soonTasks.map((r) => r.task)].map((x) => x.projectId))
  for (const r of taskRows)
    candidates.push({
      key: `task:${projectKeys.get(r.projectId) ?? r.projectId}/${r.number}`,
      kind: 'task',
      waitingSince: Date.parse(`${r.dueDate}T00:00:00Z`),
      build: () => taskItem(r),
    })
  const subjects = new Set(candidates.map((x) => x.key))
  const folded = foldMentions(
    subjects,
    mentions.map((n) => ({ ...n, createdAt: ms(n.createdAt) })),
  )
  for (const row of folded.rows)
    candidates.push({
      key: row.subject ?? `mention:${row.mention.id}`,
      kind: 'mention',
      waitingSince: row.mention.createdAt,
      build: () => ({
        kind: 'mention',
        key: row.subject ?? `mention:${row.mention.id}`,
        id: row.mention.id,
        ref: '@',
        title: row.mention.message,
        to: row.mention.link ?? '/',
        meta: row.count > 1 ? `${row.count} unread mentions` : 'Unread mention',
        at: row.mention.createdAt,
        ...(row.count > 1 ? { mentions: row.count } : {}),
      }),
    })
  candidates.sort(compareNeedsYou)
  const shown = candidates.slice(0, LIST)

  // --- Details for the rows shown ------------------------------------------------------------------------------------
  const shownChatIds = [
    ...shown.filter((x) => x.kind === 'chat').map((x) => Number(x.key.slice(5))),
    ...poolChats.map((r) => r.id),
    ...chatWaitingOnOthers.slice(0, LIST).map((r) => r.id),
  ]
  const shownTaskRows = [
    ...taskRows.filter((r) =>
      shown.some((x) => x.key === `task:${projectKeys.get(r.projectId) ?? r.projectId}/${r.number}`),
    ),
    ...soonTasks.map((r) => r.task),
  ]
  const [chatRows, unread, names, taskDTOs, pageDTOs, pagedMe, setup] = await Promise.all([
    shownChatIds.length ? db.select().from(c).where(inList(c.id, shownChatIds)) : [],
    unreadCounts(shownChatIds, user.id, false),
    namesFor([
      ...myOpenTickets.flatMap((r) => [r.creatorId, r.replier]),
      ...myPending.map((r) => r.creatorId),
      ...poolTickets.map((r) => r.creatorId),
    ]),
    toTaskDTOs(shownTaskRows),
    toPageDTOs(openPages),
    openPages.length
      ? db
          .selectDistinct({ pageId: schema.pageDeliveries.pageId })
          .from(schema.pageDeliveries)
          .where(
            and(
              eq(schema.pageDeliveries.userId, user.id),
              inList(
                schema.pageDeliveries.pageId,
                openPages.map((p) => p.id),
              ),
              inArray(schema.pageDeliveries.kind, ['page', 'escalation', 'update']),
              ne(schema.pageDeliveries.status, 'skipped'),
            ),
          )
      : [],
    user.role === 'admin' ? setupSteps(event, user.id) : null,
  ])
  const chatDTOs = new Map(
    (await toConversationDTOs(chatRows, { id: user.id, asCustomer: false })).map((d) => [d.id, d]),
  )
  const tasksById = new Map(taskDTOs.map((x) => [x.id, x]))

  function chatItem(id: number, why: 'waiting' | 'pool' | 'team', at: unknown): QueueItem | null {
    const d = chatDTOs.get(id)
    if (!d) return null
    const marked = folded.marked.get(`chat:${id}`)
    return {
      kind: 'chat',
      key: `chat:${id}`,
      id,
      ref: 'Chat',
      title: d.subject || d.customer.name,
      to: `/conversations?c=${id}`,
      meta: [
        d.customer.name,
        why === 'waiting' ? 'waiting for a reply' : why === 'team' ? 'the team replied last' : 'not picked up yet',
      ]
        .filter(Boolean)
        .join(' · '),
      at: at as QueueItem['at'],
      ...(unread.get(id) ? { unread: unread.get(id) } : {}),
      ...(marked ? { mentions: marked } : {}),
    }
  }
  function ticketItem(
    r: (typeof myPending)[number],
    why: 'new' | 'replied' | 'pool' | 'pending' | 'team',
    at: unknown,
    replier?: string | null,
  ): QueueItem {
    const marked = folded.marked.get(`ticket:${r.id}`)
    const reporter = (r.creatorId && names.get(r.creatorId)) || 'Someone'
    const reason = {
      new: 'new',
      replied: `${(replier && names.get(replier)) || 'Someone outside the team'} replied`,
      pool: 'not picked up yet',
      pending: 'Pending: waiting on them',
      team: 'the team replied last',
    }[why]
    return {
      kind: 'ticket',
      key: `ticket:${r.id}`,
      id: r.id,
      ref: `#${r.reference.slice(-8)}`,
      title: ticketTitle(r),
      to: `/tickets/${r.id}`,
      meta: [why === 'replied' ? '' : reporter, reason].filter(Boolean).join(' · '),
      at: at as QueueItem['at'],
      status: r.status,
      ...(r.urgency !== 'Default' ? { urgency: r.urgency } : {}),
      ...(marked ? { mentions: marked } : {}),
    }
  }
  function taskItem(r: (typeof taskRows)[number]): QueueItem | null {
    const x = tasksById.get(r.id)
    if (!x) return null
    const key = `task:${projectKeys.get(r.projectId) ?? r.projectId}/${r.number}`
    const marked = folded.marked.get(key)
    const overdue = !!x.dueDate && x.dueDate < today
    return {
      kind: 'task',
      key,
      id: r.id,
      ref: x.ref,
      title: x.title,
      to: `/projects/${projectKeys.get(r.projectId) ?? ''}/${r.number}`,
      // Home adds the date after "Overdue since" and "Due".
      meta: overdue ? 'Overdue since' : x.dueDate === today ? 'Due today' : 'Due',
      at: Date.parse(`${x.dueDate}T00:00:00Z`),
      due: x.dueDate,
      overdue,
      ...(marked ? { mentions: marked } : {}),
    }
  }

  const needsYou = shown.map((x) => x.build()).filter((x): x is QueueItem => !!x)

  const waitingRows = [
    ...myPending.map((r) => ({
      at: ms(r.updatedAt ?? r.createdAt),
      key: `ticket:${r.id}`,
      build: () => ticketItem(r, 'pending', r.updatedAt ?? r.createdAt),
    })),
    ...ticketWaitingOnOthers.map((r) => ({
      at: ms(r.updatedAt ?? r.createdAt),
      key: `ticket:${r.id}`,
      build: () => ticketItem(r, 'team', r.updatedAt ?? r.createdAt),
    })),
    ...chatWaitingOnOthers.map((r) => ({
      at: ms(r.lastMessageAt ?? r.createdAt),
      key: `chat:${r.id}`,
      build: () => chatItem(r.id, 'team', r.lastMessageAt ?? r.createdAt),
    })),
  ]
    // Longest waiting first.
    .sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1))
  const waiting = waitingRows
    .slice(0, LIST)
    .map((x) => x.build())
    .filter((x): x is QueueItem => !!x)

  // --- Pages and services ----------------------------------------------------------------------------------------------
  const mine = new Set(pagedMe.map((r) => r.pageId))
  const pages: QueuePage[] = pageDTOs
    .map((p) => ({
      id: p.id,
      severity: p.severity,
      subject: { type: p.subject.type, label: p.subject.label, link: p.subject.link },
      reason: p.reason,
      createdAt: p.createdAt,
      pagedYou: mine.has(p.id),
      people: p.people,
    }))
    .sort((a, b) => comparePages({ ...a, createdAt: ms(a.createdAt) }, { ...b, createdAt: ms(b.createdAt) }))
  const paged = new Set(openPages.filter((p) => p.subjectType === 'monitor').map((p) => Number(p.subjectId)))

  const chatTotal = chatNeeds.length
  const ticketTotal = ticketNeeds.length
  const taskTotal = taskRows.length
  const mentionTotal = folded.rows.length
  return {
    pages,
    servicesDown: down.filter((m) => !paged.has(m.id)),
    sections: {
      needsYou,
      unassignedChats: poolChats.map((r) => chatItem(r.id, 'pool', r.createdAt)).filter((x): x is QueueItem => !!x),
      unassignedTickets: poolTickets.map((r) => ticketItem(r, 'pool', r.createdAt)),
      waiting,
      comingUp: soonTasks.map((r) => taskItem(r.task)).filter((x): x is QueueItem => !!x),
    },
    totals: {
      needsYou: {
        all: chatTotal + ticketTotal + taskTotal + mentionTotal,
        chat: chatTotal,
        ticket: ticketTotal,
        task: taskTotal,
        mention: mentionTotal,
      },
      unassignedChats: poolChatCount?.n ?? 0,
      unassignedTickets: poolTicketCount?.n ?? 0,
      waiting: (pendingCount?.n ?? 0) + ticketWaitingOnOthers.length + chatWaitingOnOthers.length,
      comingUp: soonCount?.n ?? 0,
      openTickets: openCount?.n ?? 0,
      pages: openPageCount?.n ?? 0,
    },
    setup,
  }
})

async function projectKeysFor(ids: number[]) {
  if (!ids.length) return new Map<number, string>()
  const rows = await db
    .select({ id: schema.projects.id, key: schema.projects.key })
    .from(schema.projects)
    .where(inList(schema.projects.id, ids))
  return new Map(rows.map((p) => [p.id, p.key]))
}

/** An admin's first setup. Email and the team are needed; two-factor, a project and a monitor can wait. */
async function setupSteps(event: Parameters<typeof mailConfig>[0], userId: string): Promise<SetupStep[] | null> {
  const [mail, me, [team], [invited], [projects], [monitors]] = await Promise.all([
    mailConfig(event),
    db.query.users.findFirst({ where: eq(schema.users.id, userId), columns: { twoFactorAt: true } }),
    db
      .select({ n: count() })
      .from(schema.users)
      .where(
        and(
          eq(schema.users.isGuest, false),
          inList(schema.users.role, [...INTERNAL_ROLES]),
          ne(schema.users.id, userId),
        ),
      ),
    db
      .select({ n: count() })
      .from(schema.invites)
      .where(and(isNull(schema.invites.acceptedAt), gt(schema.invites.expiresAt, new Date()))),
    db.select({ n: count() }).from(schema.projects).where(isNull(schema.projects.archivedAt)),
    db.select({ n: count() }).from(schema.monitors),
  ])
  const steps: SetupStep[] = [
    {
      key: 'email',
      label: 'Set up email',
      description: 'Invitations and password resets are only logged until you do.',
      to: '/settings/email',
      done: mail.transport !== 'none' && !!mail.from,
      optional: false,
    },
    {
      key: 'team',
      label: 'Invite your team',
      description: 'Members work on tickets, chats and tasks; viewers only read.',
      to: '/users',
      done: (team?.n ?? 0) > 0 || (invited?.n ?? 0) > 0,
      optional: false,
    },
    {
      key: 'two-factor',
      label: 'Turn on two-factor sign-in',
      description: 'Protect your admin account.',
      to: '/account#security',
      done: !!me?.twoFactorAt,
      optional: true,
    },
    {
      key: 'project',
      label: 'Create a project',
      description: 'Plan the work that support turns up.',
      to: '/projects',
      done: (projects?.n ?? 0) > 0,
      optional: true,
    },
    {
      key: 'monitor',
      label: 'Add a monitor',
      description: 'Know when a service is down before customers tell you.',
      to: '/monitoring',
      done: (monitors?.n ?? 0) > 0,
      optional: true,
    },
  ]
  return steps.some((s) => !s.optional && !s.done) ? steps : null
}
