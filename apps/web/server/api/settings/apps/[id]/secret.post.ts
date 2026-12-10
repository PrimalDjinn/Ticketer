import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/** A new signing secret for the app's webhook and interaction requests. The old one stops at once. Shown once. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.string().max(40) }).parse)
  const secret = newWebhookSecret()
  const [app] = await db.update(schema.apps).set({ signingSecret: await encryptSecret(secret) }).where(eq(schema.apps.id, id)).returning()
  if (!app) throw createError({ status: 404, message: 'App not found' })
  await syncAppWebhook(app, secret)
  await audit(event, 'app.secret_rotated', { type: 'app', id: app.id, name: app.name })
  return { secret }
})
