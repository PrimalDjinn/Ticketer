export default defineEventHandler(async (event) => {
  const sid = await currentSessionId(event)
  if (sid) await endSession(sid)
  await clearUserSession(event)
  return { ok: true }
})
