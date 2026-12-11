/**
 * Cloudflare Workers with a base path (NUXT_APP_BASE_URL) only. Workers Static Assets serves the build's files at their
 * own paths (`/_nuxt/…`, `/sw.js`), so `/acme/_nuxt/…` misses them and reaches the Worker. This hands such requests to
 * the ASSETS binding without the base: the build's files (`/_nuxt/…`) and the files at the top of `public/`
 * (`/favicon.ico`, `/sw.js`…). Anything ASSETS doesn't have goes on to the app as usual.
 *
 * On Node, Nitro serves the same files under the base itself; with the default base `/` this does nothing.
 */
interface AssetsBinding {
  fetch(request: Request): Promise<Response>
}

const TOP_LEVEL_FILE = /^\/[^/]+\.[A-Za-z0-9]+$/

export default defineEventHandler(async (event) => {
  if (event.method !== 'GET' && event.method !== 'HEAD') return
  const cf = event.context.cloudflare as
    { request?: Request; env?: { ASSETS?: AssetsBinding }; durable?: unknown } | undefined
  const assets = cf?.env?.ASSETS
  if (!assets || !cf?.request || cf.durable || basePath() === '/') return
  // Middleware sees the path without the base.
  const path = event.path.split('?')[0]!
  if (!path.startsWith('/_nuxt/') && !TOP_LEVEL_FILE.test(path)) return
  const url = new URL(cf.request.url)
  url.pathname = path
  const response = await assets.fetch(new Request(url, { method: event.method, headers: cf.request.headers }))
  if (response.status === 404) return
  return response
})
