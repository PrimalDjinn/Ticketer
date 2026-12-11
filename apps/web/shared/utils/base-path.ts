/**
 * Serving Tenzi under a path (NUXT_APP_BASE_URL, e.g. `/acme/`) and building links to it. Pure functions shared by
 * the server, the browser and the unit tests. With the default base `/` every function returns what Tenzi used before
 * base paths existed: same URLs, same cookie names, same cookie paths.
 */

/** The session cookie's name with the default base `/` (nuxt-auth-utils' default). */
export const DEFAULT_SESSION_COOKIE = 'nuxt-auth-session'

/** `acme`, `/acme`, `/acme/` and `//acme//` all become `/acme/`; empty becomes `/`. */
export function normalizeBasePath(value: string | null | undefined): string {
  const segments = String(value ?? '')
    .split(/[/\\]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  return segments.length ? `/${segments.join('/')}/` : '/'
}

/**
 * An app path with the base in front: `/tickets/1` → `/acme/tickets/1`. Absolute URLs (`https:`…) and protocol-relative
 * ones are returned as they are. Give it app paths only: a path that already has the base gets it twice.
 */
export function joinBasePath(base: string, path: string): string {
  const root = normalizeBasePath(base)
  if (/^[a-z][a-z\d+.-]*:/i.test(path) || path.startsWith('//')) return path
  if (root === '/') return path.startsWith('/') ? path : `/${path}`
  const prefix = root.slice(0, -1)
  if (!path || path === '/') return root
  if (path.startsWith('?') || path.startsWith('#')) return `${root}${path}`
  return `${prefix}${path.startsWith('/') ? '' : '/'}${path}`
}

/** The app path for a path on this site: `/acme/tickets/1` → `/tickets/1`. Other paths are returned as they are. */
export function stripBasePath(base: string, path: string): string {
  const root = normalizeBasePath(base)
  if (root === '/') return path
  const prefix = root.slice(0, -1)
  if (path === prefix) return '/'
  return path.startsWith(root) ? path.slice(prefix.length) : path
}

/**
 * The `Path` attribute of Tenzi's cookies: `/` by default, else the base without its trailing slash (`/acme`), so
 * the browser sends them to `/acme` and `/acme/…` and never to other paths on the same host.
 */
export function cookiePathFor(base: string): string {
  const root = normalizeBasePath(base)
  return root === '/' ? '/' : root.slice(0, -1)
}

/** A cookie-safe label for the base: `/acme/` → `acme`, `/teams/acme/` → `teams-acme`. Empty for `/`. */
export function basePathLabel(base: string): string {
  return normalizeBasePath(base)
    .slice(1, -1)
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** The session cookie's name: `nuxt-auth-session` at `/`, `nuxt-auth-session-acme` at `/acme/`. */
export function sessionCookieNameFor(base: string): string {
  const label = basePathLabel(base)
  return label ? `${DEFAULT_SESSION_COOKIE}-${label}` : DEFAULT_SESSION_COOKIE
}

/**
 * Reads NUXT_SITE_URL. It names the public origin (`https://tickets.example.com`); a path in it is only accepted when
 * it is the base path itself, so `https://example.com/acme` with base `/acme/` is fine. Returns null when unset or
 * unusable, with the reason.
 */
export function parseSiteUrl(
  value: string | null | undefined,
  base: string,
): { origin: string | null; problem: string | null } {
  if (!value) return { origin: null, problem: null }
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return { origin: null, problem: `NUXT_SITE_URL is not a URL: ${value}` }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    return { origin: null, problem: `NUXT_SITE_URL must start with https:// or http://: ${value}` }
  const path = normalizeBasePath(url.pathname)
  if (path !== '/' && path !== normalizeBasePath(base)) {
    return {
      origin: url.origin,
      problem: `NUXT_SITE_URL has the path ${url.pathname}, which is ignored: Tenzi is served at ${normalizeBasePath(base)} (NUXT_APP_BASE_URL)`,
    }
  }
  return { origin: url.origin, problem: null }
}

/**
 * An absolute link to a page of this site: origin + base + path. `absoluteSiteUrl('https://x.example', '/acme/',
 * '/tickets/1')` → `https://x.example/acme/tickets/1`. Without a path, the site's home (`https://x.example/acme/`).
 */
export function absoluteSiteUrl(origin: string, base: string, path = '/'): string {
  return `${origin.replace(/\/+$/, '')}${joinBasePath(base, path)}`
}

/**
 * An absolute link to this app as a path inside it, keeping its query and hash: what push messages carry
 * (`https://example.com/acme/paging?page=pg_1` under `/acme` → `/paging?page=pg_1`).
 */
export function appPathOf(link: string, base: string): string {
  const url = new URL(link)
  return `${stripBasePath(base, url.pathname)}${url.search}${url.hash}`
}
