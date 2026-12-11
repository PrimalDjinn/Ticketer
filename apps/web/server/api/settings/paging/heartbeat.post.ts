/** Calls the heartbeat URL now, to check it, and returns how it went. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const result = await pingHeartbeat()
  if (!result) throw createError({ status: 400, message: 'Set a heartbeat address first' })
  return result
})
