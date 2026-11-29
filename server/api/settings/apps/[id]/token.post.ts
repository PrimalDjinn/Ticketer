import { z } from 'zod'

/** A new token for the app's bot. Every older token of the app stops at once. Shown once. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.string().max(40) }).parse)
  const app = await loadApp(id)
  await revokeAppTokens(app.id)
  return { token: (await issueAppToken(app)).token }
})
