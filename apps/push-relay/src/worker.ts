/**
 * The relay on Cloudflare Workers. FCM works from Workers. APNs needs HTTP/2, which workerd (and so `wrangler dev`)
 * doesn't speak; deployed Workers reach origins through Cloudflare's network, which is reported to negotiate it, but
 * this isn't verified here. If APNs requests fail from your Worker, run the Node server (src/node.ts) for iOS.
 */
import { createRelay, type RelayEnv } from './relay.ts'

let cached: { env: RelayEnv; handle: (request: Request) => Promise<Response> } | null = null

export default {
  async fetch(request: Request, env: RelayEnv): Promise<Response> {
    // The same env object comes back while the Worker instance lives; clients and token caches are kept with it.
    if (cached?.env !== env) cached = { env, handle: createRelay(env) }
    try {
      return await cached.handle(request)
    } catch (error) {
      console.error(
        JSON.stringify({ message: 'relay error', error: error instanceof Error ? error.message : String(error) }),
      )
      return Response.json({ error: 'relay_error' }, { status: 500 })
    }
  },
}
