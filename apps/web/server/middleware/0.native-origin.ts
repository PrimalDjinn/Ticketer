/**
 * Requests from the desktop and mobile apps (shared/utils/native-app.ts) come from their own origin, so they need
 * CORS. They sign in with bearer tokens only: credentials are never allowed across origins, and cookies sent from the
 * app's origin are dropped, so a cross-origin request can never act on a browser session.
 */
export default defineEventHandler((event) => {
  const origin = getRequestHeader(event, 'origin')
  if (!isNativeAppOrigin(origin)) return

  delete event.node.req.headers.cookie
  ;(event as { headers?: Headers }).headers?.delete?.('cookie')

  setResponseHeaders(event, {
    'access-control-allow-origin': origin!,
    'access-control-expose-headers':
      'content-disposition, retry-after, ratelimit-limit, ratelimit-remaining, ratelimit-reset',
    vary: 'Origin',
  })
  if (event.method !== 'OPTIONS') return
  const requested = getRequestHeader(event, 'access-control-request-headers') ?? ''
  setResponseHeaders(event, {
    'access-control-allow-methods': 'GET, HEAD, POST, PUT, PATCH, DELETE',
    // Only header names: letters, digits and dashes.
    'access-control-allow-headers':
      requested
        .split(',')
        .map((h) => h.trim())
        .filter((h) => /^[A-Za-z0-9-]{1,64}$/.test(h))
        .slice(0, 20)
        .join(', ') || 'authorization, content-type',
    'access-control-max-age': 600,
  })
  setResponseStatus(event, 204)
  return ''
})
