import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.string().min(1).max(64) })

/**
 * Admins reset someone's two-factor sign-in (they lost their phone and their recovery codes): the app, passkeys and
 * recovery codes go, so their password alone signs them in. They are told by email. Not for your own account (use
 * Account > Security). If the team requires two-factor, they are asked to set it up again after signing in.
 */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  if (id === admin.id)
    throw createError({ status: 400, message: 'Manage your own two-factor sign-in on the Account page' })
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, id) })
  if (!user || user.isGuest || user.botAppId) throw createError({ status: 404, message: 'User not found' })
  if (!user.twoFactorAt)
    throw createError({ status: 400, message: 'Two-factor sign-in is already off for this account' })
  const removed = await resetTwoFactor(user.id)
  // The lost phone may still have the app signed in: sign the app out everywhere; they sign in again with the password.
  const appsSignedOut = await revokeAppGrants(user.id)
  useLogger('two-factor').info('two-factor reset by an admin', { userId: user.id, by: admin.id, appsSignedOut })
  await audit(event, 'user.two_factor_reset', userTarget(user), removed)
  notifyAccount(event, user, 'two_factor_reset')
  return { ok: true }
})
