import type { NuxtApp } from '#app'

/**
 * `getCachedData` for data that rarely changes (members, labels, AI status, app extensions): reuse it when coming back
 * to a page instead of fetching again on every navigation. Realtime events or an explicit refresh() still update it.
 */
export function keepAcrossPages(key: string, nuxtApp: NuxtApp) {
  return nuxtApp.payload.data[key] ?? nuxtApp.static.data[key]
}
