/**
 * Runs only in the desktop and mobile apps' build (nuxt.config.ts, `NUXT_TARGET=native`). The pages are bundled in
 * the app and the server is chosen at runtime (app/native/connect.vue), so this:
 *  - points every `$fetch`/`useFetch` at that server and signs requests with the app's access token, refreshing it
 *    before it expires and once on a 401;
 *  - gives the realtime client absolute URLs and one-time tickets (the socket can't send the token);
 *  - loads server files through the shell (they need the token); on phones, opens attachments through a short-lived
 *    download link in the system browser; opens other links in the system browser;
 *  - registers phones for push notifications and opens the page of a tapped push;
 *  - sends the person to the Connect screen until they've signed in, and when they sign out.
 */
import { listen } from '@tauri-apps/api/event'
import type { NuxtApp } from '#app'
import { baseFetch, setServerFetch } from './fetch'
import { native, proxiedUrl, type SavedServer, type ServerList } from './bridge'

type Fetch = typeof globalThis.$fetch
type FetchRequest = string | URL | Request

const RETRY_CODES = [408, 409, 425, 429, 500, 502, 503, 504]
const SERVER_FILES = /^\/(files|avatars|branding)\//
const CONNECT = '/native/connect'

// Registered with `order: -10` in nuxt.config.ts: after Nuxt's router, before the session and branding plugins.
export default defineNuxtPlugin({
  name: 'native',
  async setup(nuxtApp) {
    const list = await native.servers().catch(() => ({ servers: [], active: null }))
    // Composables need the Nuxt context, which an `await` drops: everything below runs in it, and keeps the refs it
    // needs for later.
    await nuxtApp.runWithContext(() => start(nuxtApp, list))
  },
})

async function start(nuxtApp: NuxtApp, list: ServerList) {
  const router = useRouter()
  const sessionState = useState('nuxt-session')
  const server = useState<SavedServer | null>(
    'native-server',
    () => list.servers.find((s) => s.id === list.active) ?? null,
  )
  const signedIn = computed(() => !!server.value?.signedIn)
  const base = server.value?.base ?? null
  const origin = base ? new URL(base).origin : null

  // -----------------------------------------------------------------------------------------------------------------
  // Access token: in memory only, from the shell, which keeps the refresh token in the OS keychain.
  // -----------------------------------------------------------------------------------------------------------------
  let cached: { token: string; expiresAt: number } | null = null
  // Push registration on phones (below): whether the server has this phone, and when it was last told.
  let pushing = false
  let pushedAt = 0
  let pending: Promise<string | null> | null = null
  function accessToken(force = false): Promise<string | null> {
    if (!server.value?.signedIn) return Promise.resolve(null)
    if (!force && cached && cached.expiresAt - Date.now() > 60_000) return Promise.resolve(cached.token)
    pending ??= native
      .token(server.value.id, force)
      .then((token) => {
        cached = token
        return token.token
      })
      .catch(async (error: { kind?: string; message?: string }) => {
        // Only a refused refresh signs out; a network problem keeps the sign-in for the next try.
        if (error?.kind !== 'signed_out') {
          console.warn('[native] token refresh failed:', error?.message ?? error)
          return cached?.token ?? null
        }
        console.warn('[native] signed out:', error.message)
        await signedOut()
        return null
      })
      .finally(() => (pending = null))
    return pending
  }

  async function signedOut() {
    cached = null
    pushing = false
    pushedAt = 0
    if (server.value?.signedIn) {
      await native.signOut(server.value.id).catch(() => {})
      server.value = { ...server.value, signedIn: false }
    }
    sessionState.value = null
    if (router.currentRoute.value.path !== CONNECT) await router.replace(CONNECT)
  }

  // -----------------------------------------------------------------------------------------------------------------
  // $fetch: relative URLs go to the server, with the token.
  // -----------------------------------------------------------------------------------------------------------------
  const toServer = (request: FetchRequest) => {
    const url = typeof request === 'string' ? request : request instanceof URL ? request.toString() : request.url
    return url.startsWith('/') || (!!origin && url.startsWith(origin))
  }
  const serverFetch = baseFetch().create({
    baseURL: base ? base.replace(/\/$/, '') : 'http://server.invalid',
    async onRequest({ request, options }) {
      if (!toServer(request)) return
      if (!base) throw new Error('Not connected to a server yet')
      const token = await accessToken()
      if (!token) return
      const headers = new Headers(options.headers as HeadersInit | undefined)
      headers.set('authorization', `Bearer ${token}`)
      options.headers = headers
      // One retry on 401, after the token is refreshed below; the other retry rules stay as they were.
      const payload = ['POST', 'PUT', 'PATCH', 'DELETE'].includes((options.method ?? 'GET').toUpperCase())
      const codes = Array.isArray(options.retryStatusCodes) ? options.retryStatusCodes : payload ? [] : RETRY_CODES
      options.retryStatusCodes = [...new Set([...codes, 401])]
      options.retry = Math.max(typeof options.retry === 'number' ? options.retry : payload ? 0 : 1, 1)
    },
    async onResponse({ request, options, response }) {
      if (!response.ok || !server.value || !toServer(request)) return
      const path = new URL(
        typeof request === 'string' ? request : request instanceof URL ? request.toString() : request.url,
        base ?? 'http://server.invalid',
      ).pathname
      const method = (options.method ?? 'GET').toUpperCase()
      // Signing out (app/layouts/default.vue): the server ended the grant; forget the tokens here too.
      if (
        (method === 'POST' && path.endsWith('/api/auth/logout')) ||
        (method === 'DELETE' && path.endsWith('/api/_auth/session'))
      ) {
        cached = null
        await native.signOut(server.value.id).catch(() => {})
        server.value = { ...server.value, signedIn: false }
      }
    },
    async onResponseError({ request, response }) {
      if (response.status !== 401 || !toServer(request) || !server.value?.signedIn) return
      await accessToken(true)
    },
  }) as Fetch
  setServerFetch(serverFetch)

  // -----------------------------------------------------------------------------------------------------------------
  // Realtime: absolute URLs and one-time tickets.
  // -----------------------------------------------------------------------------------------------------------------
  if (base) {
    setRealtimeEndpoint({
      url: (path) => new URL(path.replace(/^\//, ''), base).toString(),
      ticket: async () => (await serverFetch<{ ticket: string }>('/api/realtime/ticket', { method: 'POST' })).ticket,
    })
  }

  // -----------------------------------------------------------------------------------------------------------------
  // Pages: the Connect screen until signed in; the server's own sign-in pages are never used in the app.
  // -----------------------------------------------------------------------------------------------------------------
  addRouteMiddleware(
    'native',
    (to) => {
      if (to.path === CONNECT) return
      if (!signedIn.value || to.path.startsWith('/auth/')) return navigateTo(CONNECT, { replace: true })
    },
    { global: true },
  )

  // -----------------------------------------------------------------------------------------------------------------
  // Links and server files.
  // -----------------------------------------------------------------------------------------------------------------
  // The server hands out paths with its base path (`/acme/files/1/a.png`); older servers and Markdown may not.
  const serverPath = base ? new URL(base).pathname : '/'
  function serverFilePath(value: string) {
    const path = value.startsWith(serverPath) ? `/${value.slice(serverPath.length)}` : value
    return SERVER_FILES.test(path) ? path : null
  }
  // Desktop downloads attachments with the token and opens them. Phones hand them to the system browser, which has no
  // session: the server gives a download link that works for a few minutes without one.
  const platform = native
    .info()
    .then((info) => info.platform)
    .catch(() => null)
  async function openServerFile(path: string) {
    const mobile = ['android', 'ios'].includes((await platform) ?? '')
    const id = path.match(/^\/files\/(\d+)\//)?.[1]
    if (!mobile || !id) return native.openFile(path)
    const { url } = await serverFetch<{ url: string }>(`/api/files/${id}/link`, { method: 'POST' })
    await native.openExternal(url)
  }

  if (base) {
    const appPath = serverFilePath
    const rewrite = (element: Element) => {
      for (const attribute of ['src', 'href', 'poster']) {
        const value = element.getAttribute(attribute)
        const path = value && appPath(value)
        if (!path) continue
        // Pictures and logos are public; attachments need the token and load through the shell.
        const url = path.startsWith('/files/') ? proxiedUrl(path) : new URL(path.slice(1), base).toString()
        element.setAttribute(attribute, url)
        if (attribute === 'href' && path.startsWith('/files/')) element.setAttribute('data-native-file', path)
      }
    }
    const scan = (root: ParentNode) =>
      root.querySelectorAll?.('[src^="/"], [href^="/"], [poster^="/"]').forEach(rewrite)
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'attributes') rewrite(mutation.target as Element)
        else mutation.addedNodes.forEach((node) => node instanceof Element && (rewrite(node), scan(node)))
      }
    }).observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['src', 'href', 'poster'],
    })
    scan(document)
  }

  document.addEventListener(
    'click',
    (event) => {
      const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!anchor || event.defaultPrevented) return
      const file = anchor.getAttribute('data-native-file')
      if (file) {
        event.preventDefault()
        openServerFile(file).catch((error) => console.error('[native] could not open file', error))
        return
      }
      const url = new URL(anchor.href, location.href)
      // Other sites, and server pages the app doesn't show, open in the browser.
      if (
        (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') &&
        url.origin !== location.origin
      ) {
        event.preventDefault()
        native.openExternal(url.toString()).catch(() => {})
      }
    },
    true,
  )
  window.open = ((url?: string | URL) => {
    if (!url) return null
    const target = new URL(url, base ?? location.href)
    const file = base && target.origin === origin ? serverFilePath(target.pathname) : null
    if (file?.startsWith('/files/')) openServerFile(`${file}${target.search}`).catch(() => {})
    else native.openExternal(target.toString()).catch(() => {})
    return null
  }) as typeof window.open

  // The tray's "Switch server…" (desktop).
  listen<string>('navigate', (event) => {
    if (typeof event.payload === 'string' && event.payload.startsWith('/')) router.push(event.payload)
  }).catch(() => {})

  // Phones draw under the status and navigation bars: keep the pages inside the safe area.
  useHead({
    meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' }],
    style: [
      {
        key: 'native-safe-area',
        textContent:
          'body{padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}',
      },
    ],
  })

  // -----------------------------------------------------------------------------------------------------------------
  // Push notifications on phones: register with the server, and open the page of a tapped push.
  // -----------------------------------------------------------------------------------------------------------------
  async function registerPush() {
    if (!signedIn.value || !server.value || Date.now() - pushedAt < 3600_000) return
    const info = await native.info().catch(() => null)
    if (info?.platform !== 'android' && info?.platform !== 'ios') return
    pushedAt = Date.now()
    try {
      const key = await serverFetch<{ publicKey: string }>('/api/push/key').catch(() => null)
      let registration = await native.pushRegister(key?.publicKey ?? null)
      // A UnifiedPush distributor answers with the endpoint a moment after the first request.
      for (let i = 0; registration?.provider === 'unifiedpush' && !registration.token && i < 5; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2000))
        registration = await native.pushRegister(key?.publicKey ?? null)
      }
      if (!registration?.token) return
      const keys =
        registration.p256dh && registration.auth ? { p256dh: registration.p256dh, auth: registration.auth } : undefined
      await serverFetch('/api/push/devices', {
        method: 'POST',
        body:
          registration.provider === 'unifiedpush'
            ? {
                provider: 'unifiedpush',
                platform: 'android',
                endpoint: registration.token,
                keys,
                appVersion: info.version,
              }
            : {
                provider: registration.provider,
                platform: info.platform,
                token: registration.token,
                appVersion: info.version,
              },
      })
      pushing = true
    } catch (error) {
      pushedAt = 0
      console.warn('[native] push registration failed:', error)
    }
  }

  const sameServer = (a: string, b: string) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '')
  async function openTappedPush() {
    const tapped = await native.pushTakeOpened().catch(() => null)
    if (!tapped?.link.startsWith('/')) return
    if (tapped.server && base && !sameServer(tapped.server, base)) {
      // A push from another server in the list: switch to it, then open the page.
      const other = (await native.servers().catch(() => null))?.servers.find((s) => sameServer(s.base, tapped.server!))
      if (!other?.signedIn) return
      await native.activate(other.id)
      window.location.replace(tapped.link)
      return
    }
    await router.push(tapped.link)
  }

  // -----------------------------------------------------------------------------------------------------------------
  // Once running: system notifications while the window isn't in front, and the account name for the server list.
  // -----------------------------------------------------------------------------------------------------------------
  nuxtApp.hook('app:mounted', () =>
    nuxtApp.runWithContext(() => {
      const { realtime } = useRealtime()
      const { site } = useSite()
      realtime?.on('notification', (event) => {
        // Phones with pushes get them from the push service when the app isn't in front.
        if (pushing) return
        if (document.visibilityState === 'hidden' || !document.hasFocus())
          native.notify(site.value.name, event.body.message).catch(() => {})
      })
      registerPush()
      openTappedPush()
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return
        openTappedPush()
        // iOS hands over the tap just after the app is back in front.
        setTimeout(openTappedPush, 600)
        registerPush()
      })
      const { user } = useUserSession()
      watch(
        user,
        (value) => {
          const current = server.value
          if (!value || !current || (current.account?.name === value.name && current.account?.email === value.email))
            return
          const account = { name: value.name, email: value.email ?? null }
          server.value = { ...current, account }
          native.setAccount(current.id, account).catch(() => {})
        },
        { immediate: true },
      )
    }),
  )

  // nuxt-auth-utils loads the session only after the first render in a prerendered shell like this one: load it now,
  // so the first page already knows who is signed in.
  if (signedIn.value) await useUserSession().fetch()
}
