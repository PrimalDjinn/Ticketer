import type { H3Event } from 'h3'

/**
 * Where this site lives, for every URL Ticketer hands out.
 *
 *  - The base path (NUXT_APP_BASE_URL, `/` by default) is where the server is mounted, e.g. `/acme/`. Paths handed to
 *    the browser (attachments, avatars, the logo) carry it: `sitePath('/files/1/a.png')` → `/acme/files/1/a.png`.
 *  - The canonical origin is NUXT_SITE_URL when set, else the origin of the request being answered. Links that leave
 *    the browser (emails, push, webhooks, GitHub issues, links given to other apps) use it: `publicUrl(event, path)`.
 *  - Addresses a client fetches and comes back to on the same host (OAuth and MCP discovery documents, the single
 *    sign-on callback, whose state cookie belongs to the host the person is on) use the request's own origin:
 *    `requestSiteUrl(event, path)`.
 *
 * Every helper takes app paths (`/tickets/1`) and adds the base itself. With base `/` and NUXT_SITE_URL unset, the
 * results are exactly the URLs Ticketer built before base paths existed.
 */

/** The path the site is served at: `/`, or e.g. `/acme/`. */
export function basePath() {
  return normalizeBasePath(useRuntimeConfig().app.baseURL)
}

/** A path for the browser on this host: `/files/1/a.png` → `/acme/files/1/a.png`. */
export function sitePath(path: string) {
  return joinBasePath(basePath(), path)
}

let warnedSiteUrl = false

/** NUXT_SITE_URL's origin, or null when unset. */
export function configuredSiteOrigin() {
  const { origin, problem } = parseSiteUrl(useRuntimeConfig().siteUrl, basePath())
  if (problem && !warnedSiteUrl) {
    warnedSiteUrl = true
    useLogger('site').warn(problem)
  }
  return origin
}

/** The canonical origin: NUXT_SITE_URL, else the origin of this request. */
export function publicOrigin(event: H3Event) {
  return configuredSiteOrigin() ?? siteOrigin(event)
}

/** An absolute link to a page of this site, for emails, push, webhooks and other apps. */
export function publicUrl(event: H3Event, path = '/') {
  return absoluteSiteUrl(publicOrigin(event), basePath(), path)
}

/** The site's address without a trailing slash (`https://x.example` or `https://x.example/acme`), canonical. */
export function publicRoot(event: H3Event) {
  return publicUrl(event, '/').replace(/\/$/, '')
}

/** An absolute URL on the host this request came to, with the base path. For discovery documents and callbacks. */
export function requestSiteUrl(event: H3Event, path = '/') {
  return absoluteSiteUrl(siteOrigin(event), basePath(), path)
}

/** `requestSiteUrl` for the site itself, without a trailing slash: an OAuth issuer, an OpenAPI server. */
export function requestSiteRoot(event: H3Event) {
  return requestSiteUrl(event, '/').replace(/\/$/, '')
}

/**
 * An absolute link without a request (scheduled jobs): NUXT_SITE_URL, else the address the team last used (see
 * `rememberSiteOrigin`), else null.
 */
export async function knownPublicUrl(path = '/') {
  const origin = await knownSiteOrigin()
  return origin ? absoluteSiteUrl(origin, basePath(), path) : null
}
