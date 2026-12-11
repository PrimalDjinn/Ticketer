import { z } from 'zod'
import { isTimeZone } from './profile'

export const HOME_ZONE_COOKIE = 'tenzi-home-zone'
export const homeZoneHint = z.string().max(64).refine(isTimeZone, 'Unknown time zone')

/** Account preference wins. Untrusted browser hints fall back to UTC. */
export function homeTimeZone(configured: string | null | undefined, cookieHint: unknown, requestHint?: string) {
  return homeZoneHint.safeParse(configured).data ?? requestHint ?? homeZoneHint.safeParse(cookieHint).data ?? 'UTC'
}

/**
 * The rules behind the team's Home queue (server/api/me/queue.get.ts), kept free of the database so they can be tested
 * (tests/queue.test.ts). What qualifies for each list is decided by the queries; this file decides the mixed-list order and calendar dates. See docs/use/home.md.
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
 * first (a chat since the customer's first unanswered message, a ticket since its latest recorded activity, a
 * task since its due date, a mention since it was made), then by key so the order never flickers.
 */
export function compareNeedsYou(a: QueueOrderable, b: QueueOrderable) {
  return tier(a) - tier(b) || a.waitingSince - b.waitingSince || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
}

/** `YYYY-MM-DD` `days` after `date` (calendar-day arithmetic, independent of DST). */
export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}

/** Tasks for Home: due today or overdue (needs you); due in the next 7 days, after today (coming up); else neither. */
export function taskBucket(due: string | null | undefined, today: string): 'needsYou' | 'comingUp' | null {
  if (!due) return null
  if (due <= today) return 'needsYou'
  return due <= addDays(today, 7) ? 'comingUp' : null
}

/** The calendar date (YYYY-MM-DD) and hour at `now` in a time zone. */
export function zonedNow(now: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) }
}
