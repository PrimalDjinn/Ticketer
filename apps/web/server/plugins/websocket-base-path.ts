/**
 * With a base path (NUXT_APP_BASE_URL), WebSocket upgrades must still find the realtime route.
 *
 * h3 finds a WebSocket handler by walking the app's stack. Middleware at `/` is skipped, but under a base path every
 * middleware is mounted at the base (`/acme`), and the walk stops at the first one, which has no WebSocket handler: the
 * socket opened and then nothing happened. This asks Nitro's router directly, with the base taken off. Nitro reads
 * `h3App.websocket` after its plugins run, on Node and in the Cloudflare Durable Object alike.
 */
type Resolver = (path: string) => Promise<{ handler?: { __websocket__?: unknown } } | undefined>

export default defineNitroPlugin((nitroApp) => {
  const base = basePath()
  if (base === '/') return
  const resolveRoute = (nitroApp.router.handler as unknown as { __resolve__?: Resolver }).__resolve__
  if (!resolveRoute) return
  const app = nitroApp.h3App
  const websocket = {
    ...app.websocket,
    async resolve(info: { request?: { url?: string }; url?: string | URL }) {
      const url = info.request?.url || info.url || '/'
      const { pathname } = typeof url === 'string' ? new URL(url, 'http://localhost') : url
      if (pathname !== base.slice(0, -1) && !pathname.startsWith(base)) return {}
      const found = await resolveRoute(stripBasePath(base, pathname))
      return found?.handler?.__websocket__ ?? {}
    },
  }
  Object.defineProperty(app, 'websocket', { configurable: true, get: () => websocket })
})
