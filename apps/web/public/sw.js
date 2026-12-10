// Ticketer service worker: shows Web Push notifications when no Ticketer tab is in front of you, and opens the
// right page when one is clicked. It caches nothing.
//
// It is registered at the site's base path (`/`, or e.g. `/acme/` when several sites share a host), and that is its
// scope. Notifications carry app paths such as `/tickets/1`, which are resolved within the scope.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

/** `/tickets/1` → `https://tickets.example.com/acme/tickets/1` (the scope always ends with a slash). */
const siteUrl = (path) => new URL(String(path || '/').replace(/^\/+/, ''), self.registration.scope).href

self.addEventListener('push', (event) => {
  let message = { title: 'Ticketer', body: '', link: '/', tag: undefined }
  try {
    message = { ...message, ...event.data.json() }
  } catch {
    if (event.data) message.body = event.data.text()
  }
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      // A focused, visible tab already shows the notification in the app (toast, bell, sound). Pages always show.
      const page = message.page
      if (!page && windows.some((w) => w.focused && w.visibilityState === 'visible')) return
      const actions = []
      if (page?.ack) actions.push({ action: 'ack', title: 'Acknowledge' })
      if (page?.resolve) actions.push({ action: 'resolve', title: 'Resolve' })
      await self.registration.showNotification(message.title, {
        body: message.body,
        tag: message.tag,
        renotify: !!message.tag,
        icon: siteUrl('/favicon.ico'),
        badge: siteUrl('/favicon.ico'),
        // A Critical page stays on screen until it's handled.
        requireInteraction: !!page?.critical,
        actions,
        data: { link: message.link || '/', page: page || null },
      })
    })(),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const page = event.notification.data?.page
  // Acknowledge and Resolve on a page: POST to its signed link, without opening anything.
  const url = page && (event.action === 'ack' ? page.ack : event.action === 'resolve' ? page.resolve : null)
  if (url) {
    event.waitUntil(fetch(url, { method: 'POST', headers: { accept: 'application/json' } }).catch(() => self.clients.openWindow(url)))
    return
  }
  const target = siteUrl(event.notification.data?.link)
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      // A tab of this site: same origin and within the scope (other sites may share the host).
      const existing = windows.find((w) => w.url.startsWith(self.registration.scope))
      if (existing) {
        await existing.focus()
        if ('navigate' in existing) await existing.navigate(target).catch(() => existing.postMessage({ type: 'navigate', url: target }))
        return
      }
      await self.clients.openWindow(target)
    })(),
  )
})
