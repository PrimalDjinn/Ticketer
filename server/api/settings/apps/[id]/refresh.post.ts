import { z } from 'zod'

/** Re-reads a shared app's manifest now. Extra scopes wait for approval. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.string().max(40) }).parse)
  const app = await loadApp(id)
  if (!app.manifestUrl) throw createError({ status: 400, message: 'Custom apps have no manifest address to check' })
  const [dto] = await appsWithBots([await refreshAppManifest(app)])
  return dto
})
