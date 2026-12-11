import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const body = z.object({
  current: z.string().min(1, 'Enter your current password').max(200),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
})

/** Changes the signed-in person's password. Accounts without one (single sign-on) manage it at their provider. */
export default defineEventHandler(async (event) => {
  const session = await requireMember(event)
  const input = await readValidatedBody(event, body.parse)
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, session.id) })
  if (!user?.passwordHash) throw createError({ status: 400, message: 'This account signs in without a password' })
  // A stolen session must not be enough to guess the password.
  const limit = [authLimit('passwordChange', user.id)]
  await refuseWhileLimited(event, limit)
  if (!(await verifyPassword(user.passwordHash, input.current))) {
    await countFailure(event, limit)
    throw createError({ status: 403, message: 'Your current password is not right' })
  }
  await clearRateLimit(limit[0]!.key)
  await db.update(schema.users).set({ passwordHash: await hashPassword(input.password) }).where(eq(schema.users.id, user.id))
  // Outstanding reset links would otherwise still work, and so would other browsers and apps signed in with the old
  // password. The browser or app making the change stays signed in.
  await db.delete(schema.passwordResets).where(eq(schema.passwordResets.userId, user.id))
  const signedOut =
    (await revokeSessions(user.id, { except: await currentSessionId(event) })) +
    (await revokeAppGrants(user.id, { except: currentAppGrant(event) }))
  useLogger('auth').info('password changed', { userId: user.id, signedOut })
  await audit(event, 'account.password_changed', { type: 'user', id: user.id, name: user.email ?? displayName(user) }, { signedOut })
  return { ok: true, signedOut }
})
