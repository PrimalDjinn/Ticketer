/**
 * The relay (src/relay.ts) for a request, on either runtime:
 *
 * - Cloudflare Workers: settings and the RATE_LIMITER binding come from the Worker's environment
 *   (`event.context.cloudflare.env`). The same env object comes back while the Worker instance lives, so clients,
 *   token caches, the denylist and the usage counts are kept with it. The denylist is shared with the location's other
 *   instances in the Cache API, and usage is reported in `event.waitUntil` after a push, about once a minute.
 * - Node: settings come from the process environment; the Node plugin (server/node/plugin.ts) sets up APNs over HTTP/2
 *   and reports usage on a timer.
 */
import { defineEventHandler, toWebRequest, type H3Event } from 'h3'
import type { DenylistCache } from '../../src/control-plane.ts'
import { createRelay, type RelayContext, type RelayDeps, type RelayEnv } from '../../src/relay.ts'

type Relay = ReturnType<typeof createRelay>

let current: { env: RelayEnv; relay: Relay } | null = null
let nodeDeps: RelayDeps = {}

/** The Node plugin's dependencies for the relay it serves (APNs over HTTP/2). */
export function setNodeDeps(deps: RelayDeps) {
  nodeDeps = deps
  current = null
}

function cloudflareEnv(event?: H3Event): RelayEnv | undefined {
  return (event?.context.cloudflare as { env?: RelayEnv } | undefined)?.env
}

/** The relay for this request's environment: the Worker's on Cloudflare, the process's on Node. */
export function useRelay(event?: H3Event): Relay {
  const workerEnv = cloudflareEnv(event)
  const env = workerEnv ?? (process.env as RelayEnv)
  if (current?.env !== env) {
    /** The Cache API's default cache, on Workers only. */
    const cache = workerEnv ? ((globalThis as { caches?: { default?: DenylistCache } }).caches?.default ?? null) : null
    current = { env, relay: createRelay(env, workerEnv ? { cache } : nodeDeps) }
  }
  return current.relay
}

/**
 * A route that answers with the relay. On Workers it gets `event.waitUntil` for the work after the answer; on Node it
 * doesn't, so usage goes out on the plugin's timer as before. A failure answers `500` with `relay_error`.
 */
export function relayHandler(
  run: (relay: Relay, request: Request, ctx?: RelayContext) => Promise<Response> | Response,
) {
  return defineEventHandler(async (event) => {
    const ctx = cloudflareEnv(event)
      ? { waitUntil: (promise: Promise<unknown>) => event.waitUntil(promise) }
      : undefined
    try {
      return await run(useRelay(event), toWebRequest(event), ctx)
    } catch (error) {
      console.error(
        JSON.stringify({ message: 'relay error', error: error instanceof Error ? error.message : String(error) }),
      )
      return Response.json({ error: 'relay_error' }, { status: 500 })
    }
  })
}
