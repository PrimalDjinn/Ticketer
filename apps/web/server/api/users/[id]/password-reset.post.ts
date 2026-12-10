import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.string().min(1).max(64) })

/**
 * Admins email someone a password reset link (valid for an hour). The link goes only to the person's own address;
 * the admin never sees it.
 */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, id) })
  if (!user || user.isGuest || user.botAppId) throw createError({ status: 404, message: 'User not found' })
  if (!user.email) throw createError({ status: 400, message: 'This account has no email address' })
  if (!user.passwordHash) throw createError({ status: 400, message: 'This account signs in without a password (single sign-on or another app)' })
  const oidc = await oidcConfig(event)
  if (oidc.only) throw createError({ status: 400, message: `Passwords are managed by ${oidc.name}` })
  if (user.suspendedAt) throw createError({ status: 400, message: 'Reactivate the account first' })
  const mail = await mailConfig(event)
  if (mail.transport === 'none' || !mail.from) throw createError({ status: 400, message: 'Email isn’t set up. Set it up under Settings > Email first.' })
  await enforceRateLimit(event, `admin-reset:${user.id}`, 5, 60 * 60_000, 'reset links for this person')
  const sent = await sendPasswordReset(event, user)
  useLogger('account').info('password reset link sent by an admin', { userId: user.id, by: admin.id, sent })
  if (!sent) throw createError({ status: 502, message: 'The mail server didn’t accept the message' })
  await audit(event, 'user.password_reset_sent', { type: 'user', id: user.id, name: user.email ?? displayName(user) })
  return { ok: true }
})
