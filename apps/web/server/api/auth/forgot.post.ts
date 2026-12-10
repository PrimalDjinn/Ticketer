import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const body = z.object({ email: z.string().trim().toLowerCase() })

export default defineEventHandler(async (event) => {
  const { email } = await readValidatedBody(event, body.parse)
  await requireCaptcha(event)
  const user = await db.query.users.findFirst({ where: eq(schema.users.email, email) })

  // Always answer the same way so the endpoint cannot be used to discover accounts.
  // Suspended accounts can't sign in, so they get no link either.
  if (user && !user.isGuest && !user.suspendedAt) {
    event.waitUntil(sendPasswordReset(event, user).then(() => {}).catch((error) => useLogger('mail').error('password reset mail failed', error)))
  }
  return { ok: true }
})
