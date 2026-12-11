export default defineWebSocketHandler({
  async upgrade(request) {
    // The desktop and mobile apps bring a one-time ticket (server/api/realtime/ticket.post.ts) instead of a cookie.
    const ticket = realtimeTicketOf(request.url)
    if (ticket) {
      if (!(await realtimeTicketUser(ticket, { consume: false }))) throw new Response('Unauthorized', { status: 401 })
      return
    }
    // Reject before the socket opens when there is no session; the client falls back to anonymous mode.
    const session = await requireUserSession(request)
    // Signed out from another device, or suspended (the session middleware doesn't see upgrade requests).
    if (!(await sessionStillValid(session))) throw new Response('Unauthorized', { status: 401 })
  },
  async open(peer) {
    const ticket = realtimeTicketOf(peer.request?.url)
    if (ticket) {
      const user = await realtimeTicketUser(ticket, { consume: true })
      if (!user) return peer.close(4401, 'Unauthorized')
      return attachWebSocket(peer, user)
    }
    const { user } = await requireUserSession(peer)
    attachWebSocket(peer, user)
  },
  message(peer, message) {
    // Clients only ever send keepalives; everything else goes through the REST API.
    if (message.text() === 'ping') peer.send('pong')
  },
  close(peer) {
    removeSink(peer.id)
  },
  error(peer) {
    removeSink(peer.id)
  },
})
