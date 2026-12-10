/** Internal: called in-process by the every-minute `exports:run` task. Not reachable from outside (utils/jobs.ts). */
export default defineEventHandler(async (event) => {
  if (event.context.scheduledJob !== true) throw createError({ status: 404, message: 'Not found' })
  return workOnExports()
})
