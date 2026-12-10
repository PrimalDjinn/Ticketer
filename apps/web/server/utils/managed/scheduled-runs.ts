import { and, eq, sql } from 'drizzle-orm'
import * as tables from '../../db/schema'
import { SCHEDULED_TASKS, type Schedule } from '../../../shared/utils/scheduled-tasks'
import type { UsageDatabase } from './usage-counts'

/**
 * Managed mode: running the scheduled jobs when the control plane asks (`POST /api/managed/cron`), for hosting where the
 * Worker has no cron triggers (Workers for Platforms). One run per schedule at a time, and not again too soon: a lock
 * row in `settings` per schedule, taken and checked in one statement so two calls can't both start.
 * Explicit imports and the database as an argument, so tests run it on SQLite.
 */

export interface ScheduleRules {
  /** A run that hasn't finished by then is presumed dead (the isolate was evicted) and no longer blocks the next. */
  lockTtlMs: number
  /** A call sooner than this after the previous run started is skipped. */
  minIntervalMs: number
}

export const SCHEDULE_RULES: Record<Schedule, ScheduleRules> = {
  '* * * * *': { lockTtlMs: 5 * 60_000, minIntervalMs: 45_000 },
  '0 * * * *': { lockTtlMs: 15 * 60_000, minIntervalMs: 45 * 60_000 },
}

const LOCK_NAMES: Record<Schedule, string> = { '* * * * *': 'minute', '0 * * * *': 'hourly' }

export function scheduleLockKey(schedule: Schedule) {
  return `managed.cron.${LOCK_NAMES[schedule]}`
}

interface LockValue {
  runId: string
  startedAt: number
  finishedAt: number | null
  lockedUntil: number
}

export type LockAttempt =
  | { ok: true; runId: string; startedAt: number }
  | { ok: false; reason: 'running' | 'too_soon'; startedAt: number; retryAfterMs: number }

function parseLock(value: unknown): Partial<LockValue> {
  const v = (typeof value === 'string' ? JSON.parse(value) : value) as Partial<LockValue> | null
  return v ?? {}
}

/** Takes the schedule's lock when no run holds it and the last one started at least `minIntervalMs` ago. */
export async function acquireScheduleLock(
  database: UsageDatabase,
  schedule: Schedule,
  options: { now?: number; runId?: string } = {},
): Promise<LockAttempt> {
  const now = options.now ?? Date.now()
  const rules = SCHEDULE_RULES[schedule]
  const key = scheduleLockKey(schedule)
  const runId = options.runId ?? crypto.randomUUID()
  const value: LockValue = { runId, startedAt: now, finishedAt: null, lockedUntil: now + rules.lockTtlMs }
  const s = tables.settings
  const taken = await database
    .insert(s)
    .values({ key, value })
    .onConflictDoUpdate({
      target: s.key,
      set: { value: sql`excluded.value` },
      setWhere: sql`coalesce(json_extract(${s.value}, '$.lockedUntil'), 0) <= ${now} and coalesce(json_extract(${s.value}, '$.startedAt'), 0) <= ${now - rules.minIntervalMs}`,
    })
    .returning({ key: s.key })
  if (taken.length) return { ok: true, runId, startedAt: now }

  const [row] = await database.select({ value: s.value }).from(s).where(eq(s.key, key))
  const held = parseLock(row?.value)
  const startedAt = held.startedAt ?? now
  if ((held.lockedUntil ?? 0) > now)
    return { ok: false, reason: 'running', startedAt, retryAfterMs: (held.lockedUntil ?? now) - now }
  return { ok: false, reason: 'too_soon', startedAt, retryAfterMs: Math.max(0, startedAt + rules.minIntervalMs - now) }
}

/** Lets the next run start (keeping `startedAt` for the interval check). Only the run holding the lock releases it. */
export async function releaseScheduleLock(
  database: UsageDatabase,
  schedule: Schedule,
  runId: string,
  now = Date.now(),
) {
  const s = tables.settings
  await database
    .update(s)
    .set({ value: sql`json_set(${s.value}, '$.lockedUntil', 0, '$.finishedAt', ${now})` })
    .where(and(eq(s.key, scheduleLockKey(schedule)), sql`json_extract(${s.value}, '$.runId') = ${runId}`))
}

export interface TaskOutcome {
  name: string
  ok: boolean
  durationMs: number
  /** What the task returned (counts only), or null. */
  result: unknown
  /** Why it failed, when it did. */
  error: string | null
}

export type ScheduleRun =
  | { ran: true; schedule: Schedule; startedAt: number; finishedAt: number; ok: boolean; tasks: TaskOutcome[] }
  | { ran: false; schedule: Schedule; reason: 'running' | 'too_soon'; startedAt: number; retryAfterMs: number }

/**
 * Runs the tasks of `schedule` (SCHEDULED_TASKS, the same list the Worker's cron triggers and Nitro's scheduler run) with
 * `runTask`, concurrently as Nitro does, under the schedule's lock. A failing task doesn't stop the others.
 */
export async function runSchedule(input: {
  database: UsageDatabase
  schedule: Schedule
  runTask: (name: string) => Promise<unknown>
  now?: () => number
}): Promise<ScheduleRun> {
  const now = input.now ?? Date.now
  const lock = await acquireScheduleLock(input.database, input.schedule, { now: now() })
  if (!lock.ok)
    return {
      ran: false,
      schedule: input.schedule,
      reason: lock.reason,
      startedAt: lock.startedAt,
      retryAfterMs: lock.retryAfterMs,
    }
  try {
    const tasks = await Promise.all(
      SCHEDULED_TASKS[input.schedule].map(async (name): Promise<TaskOutcome> => {
        const started = now()
        try {
          const value = await input.runTask(name)
          // Nitro tasks answer `{ result }`.
          const result =
            value && typeof value === 'object' && 'result' in value
              ? (value as { result: unknown }).result
              : (value ?? null)
          return { name, ok: true, durationMs: now() - started, result, error: null }
        } catch (error) {
          return {
            name,
            ok: false,
            durationMs: now() - started,
            result: null,
            error: error instanceof Error ? error.message : String(error),
          }
        }
      }),
    )
    return {
      ran: true,
      schedule: input.schedule,
      startedAt: lock.startedAt,
      finishedAt: now(),
      ok: tasks.every((t) => t.ok),
      tasks,
    }
  } finally {
    await releaseScheduleLock(input.database, input.schedule, lock.runId, now())
  }
}
