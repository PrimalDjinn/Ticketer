import { db } from 'hub:db'

const log = useLogger('managed')

/**
 * Managed mode only (404 otherwise): runs the scheduled jobs of one cron expression, for hosting where the Worker has no
 * cron triggers (Workers for Platforms). Authenticated by a control token with `aud: cron` and `schedule`. Runs exactly
 * the tasks the Worker's `scheduled` handler runs for that expression, with the same task runner and context.
 * 409 `running` while a run of the same schedule is in progress. Contract: apps/docs/guide/managed-mode.md.
 */
export default defineEventHandler(async (event) => {
  const token = await verifyControlRequest(event, 'cron')
  // verifyControlToken has checked that `schedule` is one of SCHEDULES.
  const schedule = token.schedule as Schedule
  const context = scheduledTaskContext(event)
  const run = await runSchedule({
    database: db,
    schedule,
    runTask: (name) => runTask(name, { payload: { scheduledTime: Date.now() }, context }),
  })
  if (!run.ran && run.reason === 'running') {
    setResponseHeader(event, 'retry-after', Math.max(1, Math.ceil(run.retryAfterMs / 1000)))
    throw createError({
      status: 409,
      message: `A run of "${schedule}" is in progress`,
      data: { code: 'running', schedule, startedAt: new Date(run.startedAt).toISOString() },
    })
  }
  if (!run.ran)
    return { schedule, ran: false, reason: run.reason, lastStartedAt: new Date(run.startedAt).toISOString() }
  if (!run.ok)
    log.warn('scheduled run had failures', { schedule, failed: run.tasks.filter((t) => !t.ok).map((t) => t.name) })
  return {
    schedule,
    ran: true,
    ok: run.ok,
    startedAt: new Date(run.startedAt).toISOString(),
    finishedAt: new Date(run.finishedAt).toISOString(),
    tasks: run.tasks,
  }
})
