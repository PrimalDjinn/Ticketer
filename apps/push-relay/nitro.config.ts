// The push relay as a Nitro server, one set of routes (server/routes) for two builds:
//   - Cloudflare Workers (`pnpm build:cloudflare`, preset cloudflare-module): settings from the Worker's environment,
//     the denylist shared through the Cache API. wrangler.jsonc next to this file holds the Worker's name, variables
//     and rate limiting binding; Nitro merges it into .output/server/wrangler.json.
//   - Node (`pnpm build:node`, preset node-server): settings from the process environment, APNs over HTTP/2, usage
//     reported on a timer and when the server stops (server/node/plugin.ts, added for every preset but Cloudflare's).
import { fileURLToPath } from 'node:url'
import { defineNitroConfig } from 'nitropack/config'

const nodePlugin = fileURLToPath(new URL('./server/node/plugin.ts', import.meta.url))

export default defineNitroConfig({
  compatibilityDate: '2026-11-01',
  srcDir: 'server',
  // Every import is written out, so the routes typecheck with plain `tsc`.
  imports: false,
  cloudflare: {
    deployConfig: true,
    nodeCompat: true,
  },
  modules: [
    (nitro) => {
      // The Node plugin imports node:http2, which the Worker must not bundle.
      if (!nitro.options.preset.startsWith('cloudflare')) nitro.options.plugins.push(nodePlugin)
    },
  ],
})
