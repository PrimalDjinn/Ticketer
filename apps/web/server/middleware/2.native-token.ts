/**
 * The desktop and mobile apps authenticate every request with `Authorization: Bearer tko_…` from the built-in client
 * (server/utils/native-app.ts). Such a token acts like a session cookie here. The API, MCP, OAuth and integration
 * routes keep their own token handling.
 */
const OWN_AUTH = ['/api/v1/', '/api/integrations/', '/mcp', '/oauth/', '/.well-known/']

export default defineEventHandler(async (event) => {
  const raw = nativeBearer(event)
  if (!raw) return
  const path = event.path.split('?')[0]!
  if (OWN_AUTH.some((prefix) => path.startsWith(prefix))) return
  const auth = await authenticateNativeToken(event, raw)
  if (!auth) return

  // nuxt-auth-utils' session endpoint, which the app calls like the browser does: answer from the token.
  if (path === '/api/_auth/session') {
    if (event.method === 'GET') return { user: auth.user, loggedInAt: auth.token.createdAt.getTime() }
    if (event.method === 'DELETE') {
      await revokeToken(raw)
      return { loggedOut: true }
    }
  }
  // Signing out in the app ends its grant (access and refresh token).
  if (path === '/api/auth/logout' && event.method === 'POST') {
    await revokeToken(raw)
    return { ok: true }
  }
})
