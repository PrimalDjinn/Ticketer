/**
 * Runs before anything else in the server bundle (it is listed as a Nitro polyfill in nuxt.config.ts), because Nitro
 * reads the runtime config from the environment once, when its config module loads, and freezes it.
 *
 * With NUXT_APP_BASE_URL set to a path such as `/acme/`, several sites can share one host (and so one browser origin).
 * Each one's sign-in cookie then gets its own name (`nuxt-auth-session-acme`) and is limited to its own path (`/acme`),
 * so signing in to one site never overwrites or reveals the session of another. NUXT_SESSION_NAME and
 * NUXT_SESSION_COOKIE_PATH, when set, still win. With the default base `/` nothing changes.
 *
 * Plain environment access only: on Cloudflare Workers `process.env` holds the Worker's variables at startup.
 */
import { cookiePathFor, normalizeBasePath, sessionCookieNameFor } from '../shared/utils/base-path'

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env

// Defined but empty (as Docker Compose passes an unset variable) means `/`, not an empty base.
if (env && env.NUXT_APP_BASE_URL !== undefined) {
  const base = normalizeBasePath(env.NUXT_APP_BASE_URL)
  env.NUXT_APP_BASE_URL = base
  if (base !== '/') {
    env.NUXT_SESSION_NAME ||= sessionCookieNameFor(base)
    env.NUXT_SESSION_COOKIE_PATH ||= cookiePathFor(base)
  }
}
