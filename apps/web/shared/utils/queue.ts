/**
 * The rules behind the team's Home queue (server/api/me/queue.get.ts), kept free of the database so they can be tested
 * (tests/queue.test.ts). What qualifies for each list is decided by the queries; this file decides the order, folds
 * mentions into the row they're about, and keeps one row per subject. See docs/use/home.md.
 */

/** What a subject looks like for ordering: its key, kind, ticket urgency and when it started waiting (ms). */
export interface QueueOrderable {
  key: string
  kind: 'ticket' | 'chat' | 'task' | 'mention'
  urgency?: 'Urgent' | 'Emergency'
  waitingSince: number
}

const tier = (x: QueueOrderable) => (x.urgency === 'Emergency' ? 0 : x.urgency === 'Urgent' ? 1 : 2)

/**
 * Needs you: Emergency tickets, then Urgent tickets, then everything else; within each, whatever has waited longest
 * first (a chat since the customer's first unanswered message, a ticket since the outside reply or since it opened, a
 * task since its due date, a mention since it was made), then by key so the order never flickers.
 */
export function compareNeedsYou(a: QueueOrderable, b: QueueOrderable) {
  return tier(a) - tier(b) || a.waitingSince - b.waitingSince || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
}

/** Unassigned tickets: Emergency, then Urgent, then the rest; oldest first, then by key. Chats: oldest first. */
export const compareUnassigned = compareNeedsYou

export interface PageOrderable {
  id: string
  severity: 'urgent' | 'critical'
  pagedYou: boolean
  createdAt: number
}

/** Pages: critical first, then those that paged you, then the oldest, then by id. */
export function comparePages(a: PageOrderable, b: PageOrderable) {
  return (
    (a.severity === 'critical' ? 0 : 1) - (b.severity === 'critical' ? 0 : 1) ||
    Number(b.pagedYou) - Number(a.pagedYou) ||
    a.createdAt - b.createdAt ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}

/**
 * The subject a link in the app is about, so a mention can be matched with the row for its ticket, chat or task:
 * `/tickets/12#comment-3` → `ticket:12`, `/conversations?c=4` → `chat:4`, `/projects/WEB/3` → `task:WEB/3`. Anything
 * else (a project, a monitor, no link) → null.
 */
export function subjectOf(link: string | null | undefined): string | null {
  if (!link) return null
  let url: URL
  try {
    url = new URL(link, 'http://x')
  } catch {
    return null
  }
  const ticket = /^\/tickets\/(\d+)\/?$/.exec(url.pathname)
  if (ticket) return `ticket:${ticket[1]}`
  const task = /^\/projects\/([^/]+)\/(\d+)\/?$/.exec(url.pathname)
  if (task) return `task:${decodeURIComponent(task[1]!).toUpperCase()}/${task[2]}`
  if (/^\/conversations\/?$/.test(url.pathname)) {
    const c = url.searchParams.get('c')
    if (c && /^\d+$/.test(c)) return `chat:${c}`
  }
  return null
}

export interface MentionLike {
  id: number
  link: string | null
  createdAt: number
}

/**
 * Folds mentions into the rows they're about. A mention whose subject is already in the list marks that row
 * (`mentions` counts them) instead of adding one; mentions about the same other subject become one row, the oldest
 * unread one, since it has waited longest. Returns the mention rows still to add, with how many each stands for.
 */
export function foldMentions<M extends MentionLike>(
  subjects: ReadonlySet<string>,
  mentions: readonly M[],
): { marked: Map<string, number>; rows: { mention: M; subject: string | null; count: number }[] } {
  const marked = new Map<string, number>()
  const bySubject = new Map<string, { mention: M; subject: string | null; count: number }>()
  const rows: { mention: M; subject: string | null; count: number }[] = []
  for (const m of [...mentions].sort((a, b) => a.createdAt - b.createdAt || a.id - b.id)) {
    const subject = subjectOf(m.link)
    if (subject && subjects.has(subject)) {
      marked.set(subject, (marked.get(subject) ?? 0) + 1)
      continue
    }
    if (subject) {
      const row = bySubject.get(subject)
      if (row) {
        row.count++
        continue
      }
      const created = { mention: m, subject, count: 1 }
      bySubject.set(subject, created)
      rows.push(created)
    } else rows.push({ mention: m, subject: null, count: 1 })
  }
  return { marked, rows }
}

/** `YYYY-MM-DD` `days` after `date` (UTC calendar days, as the queue's "today" is). */
export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}

/** Tasks for Home: due today or overdue (needs you); due in the next 7 days, after today (coming up); else neither. */
export function taskBucket(due: string | null | undefined, today: string): 'needsYou' | 'comingUp' | null {
  if (!due) return null
  if (due <= today) return 'needsYou'
  return due <= addDays(today, 7) ? 'comingUp' : null
}
