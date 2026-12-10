import { z } from 'zod'

const body = z.object({ enabled: z.boolean().optional(), approvePendingScopes: z.literal(true).optional() })

/** Turn an app on or off, or approve the extra scopes a newer manifest asks for. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.string().max(40) }).parse)
  const input = await readValidatedBody(event, body.parse)
  let app = await loadApp(id)
  const target = { type: 'app', id: app.id, name: app.name }
  if (input.enabled !== undefined) {
    await setAppEnabled(app, input.enabled)
    if (input.enabled !== app.enabled) await audit(event, input.enabled ? 'app.enabled' : 'app.disabled', target)
  }
  if (input.approvePendingScopes && app.pendingScopes) {
    const before = app.scopes
    app = await approvePendingScopes(app)
    await audit(event, 'app.scopes_approved', target, { changed: ['scopes'], before: { scopes: before }, after: { scopes: app.scopes } })
  }
  const [dto] = await appsWithBots([await loadApp(app.id)])
  return dto
})
