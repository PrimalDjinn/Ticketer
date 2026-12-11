import { sql } from 'drizzle-orm'
import type { QueueItem, TicketStatus, TicketUrgency } from '../../shared/types'

export const HOME_LIST_LIMIT = 25
const LIST = HOME_LIST_LIMIT

export type WorkRow = {
  section: 'needsYou' | 'unassignedChats' | 'unassignedTickets' | 'waiting' | 'comingUp'
  kind: QueueItem['kind']
  id: number
  key: string
  subject: string
  title: string | null
  info: string | null
  reference: string
  actor: string | null
  at: number
  urgency: TicketUrgency | null
  status: TicketStatus | null
  due: string | null
  mentions: number
  mentionId: number | null
  total: number
  rank: number
}

/** Every eligible subject, before any limit. Links are the canonical app paths used by mention notifications. */
function workQuery(userId: string, today: string, week: string) {
  return sql`with chat_work as (
    select c.id, c.assignee_id, c.subject, c.customer_id, c.created_at, c.last_message_at, (select min(x.created_at) from conversation_messages x
      where x.conversation_id = c.id and x.internal = 0 and x.author_id = c.customer_id
      and x.id > coalesce((select max(y.id) from conversation_messages y where y.conversation_id = c.id
        and y.internal = 0 and (y.author_id is null or y.author_id <> c.customer_id)), 0)) as waiting
    from conversations c where c.status = 'open' and (c.assignee_id = ${userId} or c.assignee_id is null)
  ), work(section, kind, id, key, subject, title, info, reference, actor, at, urgency, status, due) as (
    select case when c.assignee_id is null then 'unassignedChats' when c.waiting is not null then 'needsYou' else 'waiting' end,
      'chat', c.id, 'chat:' || c.id, '/conversations?c=' || c.id, c.subject, null, 'Chat', c.customer_id,
      case when c.assignee_id is null then c.created_at else coalesce(c.waiting,c.last_message_at,c.created_at) end,
      null, null, null from chat_work c
    union all
    select case when t.assignee_id is null then 'unassignedTickets' when t.status = 'Open' then 'needsYou' else 'waiting' end,
      'ticket', t.id, 'ticket:' || t.id, '/tickets/' || t.id, t.title, t.info, '#' || substr(t.reference,-8), t.creator_id,
      case when t.assignee_id is null then t.created_at else coalesce(t.updated_at,
        (select max(x.created_at) from comments x where x.ticket_id = t.id and x.internal = 0), t.created_at) end,
      t.urgency, t.status, null from tickets t
      where (t.assignee_id = ${userId} and t.status in ('Open','Pending')) or (t.assignee_id is null and t.status = 'Open')
    union all
    select case when k.due_date <= ${today} then 'needsYou' else 'comingUp' end,
      'task', k.id, 'task:' || p.key || '/' || k.number, '/projects/' || p.key || '/' || k.number,
      k.title, null, p.key || '-' || k.number, null, unixepoch(k.due_date)*1000, null, null, k.due_date
      from tasks k join projects p on p.id = k.project_id join project_statuses s on s.id = k.status_id
      where k.assignee_id = ${userId} and s.is_done = 0 and k.due_date <= ${week}
  ), ranked_work as (
    select *, count(*) over (partition by section, case when section = 'needsYou' then kind else '' end) as total,
      row_number() over (partition by section, case when section = 'needsYou' then kind else '' end
        order by case when section in ('needsYou','unassignedTickets') then case urgency when 'Emergency' then 0 when 'Urgent' then 1 else 2 end else 2 end, at, key) as rank
    from work
  ), visible_work as (
    select * from ranked_work where rank <= ${LIST}
  ), unread_mentions as (
    select id, message, link, created_at,
      case when link is null or link = '' then 'mention:' || id
        when instr(link,'#') > 0 then substr(link,1,instr(link,'#')-1) else link end as subject
    from notifications where user_id = ${userId} and type = 'mention' and read_at is null
  ), mention_groups as (
    select subject, count(*) as mentions, (select a.id from unread_mentions a where a.subject = n.subject order by a.created_at, a.id limit 1) as mentionId
      from unread_mentions n group by subject
  ), standalone_mentions(section, kind, id, key, subject, title, info, reference, actor, at, urgency, status, due, mentions, mentionId) as (
    select 'needsYou', 'mention', n.id, case when n.subject like '/tickets/%' then 'ticket:' || substr(n.subject,10)
      when n.subject like '/projects/%' then 'task:' || substr(n.subject,11) else 'mention:' || n.id end,
      n.subject, n.message, n.link, '@', null, n.created_at, null, null, null, m.mentions, m.mentionId
      from mention_groups m join unread_mentions n on n.id = m.mentionId
      where not exists (select 1 from visible_work w where w.subject = m.subject)
  )`
}

/** Window counts and ordering operate on the complete result, before the response is capped. */
export function homeWorkRows(userId: string, today: string, week: string, mentionPage: number) {
  // Needs you exposes each kind's excerpt through its filters, even if a row isn't in the mixed first 25.
  // Fold against those excerpts and the other visible sections, never against an omitted subject.
  return sql`${workQuery(userId, today, week)}, ranked_mentions as (
      select *, count(*) over () as total, row_number() over (order by at, key) as rank
      from standalone_mentions
    ) select w.section, w.kind, w.id, w.key, w.subject, w.title, w.info, w.reference, w.actor, w.at,
      w.urgency, w.status, w.due, coalesce(m.mentions,0) as mentions, m.mentionId, w.total, w.rank
      from visible_work w left join mention_groups m on m.subject = w.subject
      union all
      select * from ranked_mentions where rank <= ${LIST}
        or (rank > ${(mentionPage - 1) * LIST} and rank <= ${mentionPage * LIST})
      order by rank`
}

/** Best personal channel status; skipped deliveries are not a recipient signal. */
export function homePageDelivery(userId: string) {
  return sql<number>`coalesce((select min(case d.status when 'sent' then 1 when 'pending' then 2 when 'held' then 3 when 'failed' then 4 end)
    from page_deliveries d where d.page_id = "pages"."id" and d.user_id = ${userId}
    and d.kind in ('page','escalation','update')), 5)`
}

export const homePageOrder = sql`case "pages"."severity" when 'critical' then 0 else 1 end`
export const uncoveredMonitor = sql`not exists (select 1 from pages p where p.state = 'open' and p.subject_type = 'monitor' and p.subject_id = cast("monitors"."id" as text))`
