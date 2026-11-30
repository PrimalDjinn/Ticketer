/** Public status page: services an admin made public, under their public names. Cached for a minute. */
const cachedServices = defineCachedFunction(() => publicServices(), { maxAge: 60, swr: true, name: 'public-services', getKey: () => 'all' })

export default defineEventHandler(async (): Promise<{ services: PublicServiceDTO[] }> => ({ services: await cachedServices() }))
