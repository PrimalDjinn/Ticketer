/**
 * With a base path (NUXT_APP_BASE_URL), fixes the few asset URLs a module bakes into pages at build time: @nuxt/fonts
 * inlines its `@font-face` rules with `url(/_nuxt/fonts/…)`, which would miss the base. Nuxt's own links and scripts
 * already carry it. With the default base `/` this does nothing.
 */
export default defineNitroPlugin((nitroApp) => {
  const base = basePath()
  if (base === '/') return
  const assets = useRuntimeConfig().app.buildAssetsDir || '/_nuxt/'
  const prefix = joinBasePath(base, assets)
  const pattern = new RegExp(`url\\((['"]?)${assets.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g')
  nitroApp.hooks.hook('render:response', (response) => {
    if (typeof response.body === 'string')
      response.body = response.body.replace(pattern, (_, quote: string) => `url(${quote}${prefix}`)
  })
})
