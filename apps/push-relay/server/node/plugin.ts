/**
 * The relay on Node (every preset but Cloudflare's; added in nitro.config.ts, so the Worker never bundles node:http2).
 * APNs only speaks HTTP/2, which Node's fetch doesn't: Apple's servers get a fetch built on node:http2, plain http
 * mocks (APNS_BASE_URL=http://…) the usual one. Pushes per key go to the control plane once a minute, and once more
 * when the server stops (Nitro's close hook, on SIGTERM and SIGINT).
 */
import { defineNitroPlugin } from 'nitropack/runtime'
import { http2Fetch } from '../../src/http2-fetch.ts'
import type { RelayEnv } from '../../src/relay.ts'
import { setNodeDeps, useRelay } from '../utils/relay.ts'

export default defineNitroPlugin((nitroApp) => {
  const env = process.env as RelayEnv
  setNodeDeps({ apnsFetch: env.APNS_BASE_URL?.startsWith('http://') ? undefined : http2Fetch })
  // Made now rather than on the first request, so missing settings are logged when the server starts.
  const relay = useRelay()
  const reporting = setInterval(() => void relay.reportUsage(), 60_000)
  reporting.unref()
  nitroApp.hooks.hook('close', async () => {
    clearInterval(reporting)
    await relay.reportUsage()
  })
})
