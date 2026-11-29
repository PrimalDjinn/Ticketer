import { z } from 'zod'

const body = z.object({ enabled: z.boolean().optional(), approvePendingScopes: z.literal(true).optional() })

/** Turn an app on or off, or approve the extra scopes a newer manifest asks for. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.string().max(40) }).parse)
  const input = await readValidatedBody(event, body.parse)
  let app = await loadApp(id)
  if (input.enabled !== undefined) await setAppEnabled(app, input.enabled)
  if (input.approvePendingScopes) app = await approvePendingScopes(app)
  const [dto] = await appsWithBots([await loadApp(app.id)])
  return dto
})
