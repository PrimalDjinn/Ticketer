/** Internal: called in-process by the every-minute `monitors:check` task. Not reachable from outside (utils/jobs.ts). */
export default defineEventHandler(async (event) => {
  if (event.context.scheduledJob !== true) throw createError({ status: 404, message: 'Not found' })
  const result = await checkDueMonitors(event)
  // The heartbeat says the job ran: an outside service notices when it stops. A failed ping is only logged.
  await pingHeartbeat().catch((error) => useLogger('paging').warn('heartbeat failed', error instanceof Error ? error.message : String(error)))
  return result
})
