export default defineWebSocketHandler({
  async upgrade(request) {
    // Reject before the socket opens when there is no session; the client falls back to anonymous mode.
    const session = await requireUserSession(request)
    // Signed out from another device, or suspended (the session middleware doesn't see upgrade requests).
    if (!(await sessionStillValid(session))) throw new Response('Unauthorized', { status: 401 })
  },
  async open(peer) {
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
