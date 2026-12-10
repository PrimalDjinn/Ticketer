/**
 * Paths and links to this site from the browser, with the base path the server runs at (NUXT_APP_BASE_URL, `/` by
 * default). `<NuxtLink to>`, `navigateTo` and `$fetch` add the base themselves; use these for everything else: plain
 * `href`s and `external` links to server routes, WebSocket and EventSource URLs, the service worker, cookies, and links
 * people copy.
 */
export function useSitePaths() {
  // The desktop and mobile apps: their pages are local, the site is the server they're connected to
  // (app/native/plugin.client.ts). Links to it are absolute; cookies stay the app's own.
  if (__NATIVE__) {
    const server = useState<{ base: string } | null>('native-server').value
    if (server) {
      const root = new URL(server.base)
      const remoteBase = normalizeBasePath(root.pathname)
      const link = (path: string) => absoluteSiteUrl(root.origin, remoteBase, path)
      return { base: '/', cookiePath: '/', path: link, url: link }
    }
  }
  const base = normalizeBasePath(useRuntimeConfig().app.baseURL)
  const origin = useRequestURL().origin
  return {
    /** `/` or e.g. `/acme/`. */
    base,
    /** The `path` for cookies, so they stay with this site when others share the host. */
    cookiePath: cookiePathFor(base),
    /** `/api/x` → `/acme/api/x`. */
    path: (path: string) => joinBasePath(base, path),
    /** `/issues/T-1` → `https://tickets.example.com/acme/issues/T-1`, on the host the page was opened on. */
    url: (path: string) => absoluteSiteUrl(origin, base, path),
  }
}
