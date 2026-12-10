import { z } from 'zod'

/**
 * The Content-Security-Policy forbids `eval` (server/plugins/content-security-policy.ts). Zod would otherwise probe for
 * it with `new Function('')` and, though it falls back on its own, the browser reports a violation on every page.
 */
export default defineNuxtPlugin({
  name: 'zod-jitless',
  enforce: 'pre',
  setup() {
    z.config({ jitless: true })
  },
})
