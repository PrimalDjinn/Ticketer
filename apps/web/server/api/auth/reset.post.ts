import { and, eq, gt, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const body = z.object({
  token: z.string().min(16).max(128),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
})

export default defineEventHandler(async (event) => {
  const { token, password } = await readValidatedBody(event, body.parse)
  // Reset links can't be guessed (256 bits), but whoever keeps trying is stopped after a few.
  const limit = [authLimit('resetFailures', clientAddressKey(event))]
  await refuseWhileLimited(event, limit)
  const reset = await db.query.passwordResets.findFirst({
    where: and(
      eq(schema.passwordResets.tokenHash, await sha256(token)),
      isNull(schema.passwordResets.usedAt),
      gt(schema.passwordResets.expiresAt, new Date()),
    ),
  })
  if (!reset) {
    await countFailure(event, limit)
    throw createError({ status: 400, message: 'This reset link is invalid or has expired' })
  }
  if (await isSuspended(reset.userId)) throw suspendedError()

  const [user] = await db
    .update(schema.users)
    .set({ passwordHash: await hashPassword(password) })
    .where(eq(schema.users.id, reset.userId))
    .returning()
  await db.update(schema.passwordResets).set({ usedAt: new Date() }).where(eq(schema.passwordResets.userId, reset.userId))
  // Whoever knew the old password is signed out everywhere, in browsers and in the app.
  await revokeSessions(reset.userId)
  await revokeAppGrants(reset.userId)
  // Proving the mailbox lifts a sign-in lock on the account.
  if (user?.email) await clearRateLimit(authLimit('loginAccount', await emailKey(user.email)).key)

  await audit(event, 'account.password_reset', userTarget(user!), undefined, { actor: personActor(user!) })
  // A new password doesn't get round two-factor sign-in: the second step is still needed before a session starts.
  if (user!.twoFactorAt && canUseTwoFactor(user!)) return { twoFactor: await twoFactorChallenge(user!, 'reset') }
  await startSession(event, user!, { verified: true })
  return toPublicUser(user!)
})
