/**
 * A one-time ticket to open the realtime connection (`/_realtime/ws?ticket=…`, `/_realtime/sse?ticket=…`) without a
 * session cookie: the desktop and mobile apps sign in with bearer tokens, which WebSockets and EventSource can't send.
 * It is valid for a minute and opens one connection.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMember(event)
  setHeader(event, 'cache-control', 'no-store')
  return newRealtimeTicket(user.id)
})
