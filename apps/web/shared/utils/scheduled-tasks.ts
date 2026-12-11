// The scheduled jobs and when they run: one list for Nitro's `scheduledTasks` (nuxt.config.ts), the Worker's
// `triggers.crons` (wrangler.jsonc, which must list the same expressions) and managed mode's `POST /api/managed/cron`
// (for hosting without cron triggers), so every way of running them runs the same tasks.

export const SCHEDULED_TASKS = {
  // Hourly; the reminders job itself only acts at the hour chosen in Settings → Reminders.
  '0 * * * *': ['reminders:due'],
  '* * * * *': ['webhooks:deliver', 'monitors:check', 'exports:run'],
} as const satisfies Record<string, readonly string[]>

export type Schedule = keyof typeof SCHEDULED_TASKS
export const SCHEDULES = Object.keys(SCHEDULED_TASKS) as Schedule[]

export function isSchedule(value: unknown): value is Schedule {
  return typeof value === 'string' && Object.hasOwn(SCHEDULED_TASKS, value)
}
