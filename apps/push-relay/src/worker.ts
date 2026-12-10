/**
 * The relay on Cloudflare Workers. FCM works from Workers. APNs needs HTTP/2, which workerd (and so `wrangler dev`)
 * doesn't speak; deployed Workers reach origins through Cloudflare's network, which is reported to negotiate it, but
 * this isn't verified here. If APNs requests fail from your Worker, run the Node server (src/node.ts) for iOS.
 */
import type { DenylistCache } from './control-plane.ts'
import { createRelay, type RelayContext, type RelayEnv } from './relay.ts'

let cached: { env: RelayEnv; handle: ReturnType<typeof createRelay> } | null = null

/** The Cache API's default cache: shares the control plane's denylist between this location's isolates. */
const cache = (globalThis as { caches?: { default?: DenylistCache } }).caches?.default ?? null

export default {
  async fetch(request: Request, env: RelayEnv, ctx: RelayContext): Promise<Response> {
    // The same env object comes back while the Worker instance lives; clients, token caches, the denylist and the
    // usage counts are kept with it. Usage is reported in ctx.waitUntil after a request, about once a minute.
    if (cached?.env !== env) cached = { env, handle: createRelay(env, { cache }) }
    try {
      return await cached.handle(request, ctx)
    } catch (error) {
      console.error(
        JSON.stringify({ message: 'relay error', error: error instanceof Error ? error.message : String(error) }),
      )
      return Response.json({ error: 'relay_error' }, { status: 500 })
    }
  },
}
