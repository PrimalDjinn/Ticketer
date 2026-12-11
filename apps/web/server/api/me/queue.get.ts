import { and, asc, count, eq, gt, isNull, ne, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

import {
  HOME_LIST_LIMIT as LIST,
  homeWorkRows,
  homePageDelivery,
  homePageOrder,
  uncoveredMonitor,
  type WorkRow,
} from '../../utils/home-queue'
const query = z.object({
  mentionPage: z.coerce.number().int().min(1).max(1000000).default(1),
  timeZone: homeZoneHint.optional(),
})

export default defineEventHandler(async (event): Promise<QueueDTO> => {
  const user = await requireInternal(event)
  setResponseHeader(event, 'cache-control', 'private, no-store')
  const { mentionPage, timeZone: requestZone } = await getValidatedQuery(event, query.parse)
  const account = await db.query.users.findFirst({ where: eq(schema.users.id, user.id), columns: { timeZone: true } })
  const timeZone = homeTimeZone(account?.timeZone, getCookie(event, HOME_ZONE_COOKIE), requestZone)
  const today = zonedNow(new Date(), timeZone).date
  const week = addDays(today, 7)
  const p = schema.pages
  // A successful personal delivery takes priority; a pending/held/failed one also identifies a routed recipient.
  const delivery = homePageDelivery(user.id)
  const [rows, [openCount], openPages, [openPageCount], down, setup] = await Promise.all([
    db.all<WorkRow>(homeWorkRows(user.id, today, week, mentionPage)),
    db.select({ n: count() }).from(schema.tickets).where(eq(schema.tickets.status, 'Open')),
    db
      .select({ page: p, delivery })
      .from(p)
      .where(eq(p.state, 'open'))
      .orderBy(homePageOrder, delivery, asc(p.createdAt), asc(p.id))
      .limit(50),
    db.select({ n: count() }).from(p).where(eq(p.state, 'open')),
    db
      .select({ id: schema.monitors.id, name: schema.monitors.name })
      .from(schema.monitors)
      .where(and(eq(schema.monitors.enabled, true), eq(schema.monitors.state, 'down'), uncoveredMonitor))
      .orderBy(asc(schema.monitors.name), asc(schema.monitors.id)),
    user.role === 'admin' ? setupSteps(event, user.id) : null,
  ])
  const [names, unread, pageDTOs] = await Promise.all([
    namesFor(rows.map((r) => r.actor)),
    unreadCounts(
      rows.filter((r) => r.kind === 'chat').map((r) => r.id),
      user.id,
      false,
    ),
    toPageDTOs(openPages.map((r) => r.page)),
  ])
  // Resolve mention destinations against existing subjects. Deleted subjects remain dismissible, with no dead link.
  const mentionSubjects = rows.filter((r) => r.kind === 'mention').map((r) => r.subject)
  const existing = mentionSubjects.length
    ? await db.all<{ subject: string }>(sql`
    select '/tickets/' || id as subject from tickets where ${inList(sql`'/tickets/' || id`, mentionSubjects)}
    union all select '/projects/' || p.key || '/' || k.number from tasks k join projects p on p.id = k.project_id
      where ${inList(sql`'/projects/' || p.key || '/' || k.number`, mentionSubjects)}
    union all select '/conversations?c=' || id from conversations where ${inList(sql`'/conversations?c=' || id`, mentionSubjects)}`)
    : []
  const available = new Set(existing.map((r) => r.subject))
  function item(r: WorkRow): QueueItem {
    const who = (r.actor && names.get(r.actor)) || 'Someone'
    const overdue = !!r.due && r.due < today
    let meta = ''
    if (r.kind === 'chat')
      meta = `${who} · ${r.section === 'needsYou' ? 'waiting for a reply' : r.section === 'waiting' ? 'the team replied last' : 'not picked up yet'}`
    if (r.kind === 'ticket')
      meta = `${who} · ${r.section === 'waiting' ? 'Pending: waiting on them' : r.section === 'unassignedTickets' ? 'not picked up yet' : 'Open: needs your attention'}`
    if (r.kind === 'task') meta = overdue ? 'Overdue since' : r.due === today ? 'Due today' : 'Due'
    if (r.kind === 'mention')
      meta = available.has(r.subject)
        ? `${r.mentions} unread mention${r.mentions === 1 ? '' : 's'}`
        : 'Item no longer available'
    return {
      kind: r.kind,
      id: r.id,
      key: r.key,
      ref: r.reference,
      at: r.at,
      meta,
      title: r.kind === 'ticket' ? ticketTitle({ title: r.title, info: r.info ?? '' }) : r.title || who,
      to: r.kind === 'mention' ? (available.has(r.subject) ? (r.info ?? r.subject) : null) : r.subject,
      ...(r.urgency && r.urgency !== 'Default' ? { urgency: r.urgency } : {}),
      ...(r.status ? { status: r.status } : {}),
      ...(r.due ? { due: r.due, overdue } : {}),
      ...(unread.get(r.id) && r.kind === 'chat' ? { unread: unread.get(r.id) } : {}),
      ...(r.mentionId ? { mentions: r.mentions, mentionId: r.mentionId } : {}),
    }
  }
  const list = (section: WorkRow['section']) => rows.filter((r) => r.section === section).map(item)
  const total = (section: WorkRow['section'], kind?: QueueItem['kind']) =>
    rows.find((r) => r.section === section && (!kind || r.kind === kind))?.total ?? 0
  const byKind = {
    chat: list('needsYou').filter((r) => r.kind === 'chat'),
    ticket: list('needsYou').filter((r) => r.kind === 'ticket'),
    task: list('needsYou').filter((r) => r.kind === 'task'),
    mention: rows
      .filter(
        (r) =>
          r.section === 'needsYou' &&
          r.kind === 'mention' &&
          r.rank > (mentionPage - 1) * LIST &&
          r.rank <= mentionPage * LIST,
      )
      .map(item),
  }
  const needsYou = rows
    .filter((r) => r.section === 'needsYou' && r.rank <= LIST)
    .map(item)
    .sort((a, b) => compareNeedsYou({ ...a, waitingSince: Number(a.at) }, { ...b, waitingSince: Number(b.at) }))
    .slice(0, LIST)
  const needsTotals = {
    chat: total('needsYou', 'chat'),
    ticket: total('needsYou', 'ticket'),
    task: total('needsYou', 'task'),
    mention: total('needsYou', 'mention'),
  }
  return {
    owner: { id: user.id, role: user.role },
    today,
    timeZone,
    followsBrowser: !account?.timeZone,
    pages: pageDTOs.map((page, i) => ({
      id: page.id,
      severity: page.severity,
      subject: page.subject,
      reason: page.reason,
      createdAt: page.createdAt,
      delivery: (['sent', 'pending', 'held', 'failed'] as const)[openPages[i]!.delivery - 1] ?? null,
    })),
    servicesDown: down,
    sections: {
      needsYou,
      unassignedChats: list('unassignedChats'),
      unassignedTickets: list('unassignedTickets'),
      waiting: list('waiting'),
      comingUp: list('comingUp'),
    },
    byKind,
    totals: {
      needsYou: { ...needsTotals, all: Object.values(needsTotals).reduce((a, b) => a + b, 0) },
      unassignedChats: total('unassignedChats'),
      unassignedTickets: total('unassignedTickets'),
      waiting: total('waiting'),
      comingUp: total('comingUp'),
      openTickets: openCount?.n ?? 0,
      pages: openPageCount?.n ?? 0,
    },
    setup,
  }
})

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
          isNull(schema.users.suspendedAt),
        ),
      ),
    db
      .select({ n: count() })
      .from(schema.invites)
      .where(
        and(
          isNull(schema.invites.acceptedAt),
          gt(schema.invites.expiresAt, new Date()),
          inList(schema.invites.role, [...INTERNAL_ROLES]),
        ),
      ),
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
