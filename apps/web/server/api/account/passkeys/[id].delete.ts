import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.string().min(1).max(1400) })

/** Removes one of your passkeys. Without an app or another passkey left, two-factor sign-in goes off. */
export default defineEventHandler(async (event) => {
  const user = await requireTwoFactorAccount(event)
  await requireRecentVerification(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  const passkey = await db.query.passkeys.findFirst({
    where: and(eq(schema.passkeys.id, id), eq(schema.passkeys.userId, user.id)),
  })
  if (!passkey) throw createError({ status: 404, message: 'Passkey not found' })
  await assertMayRemoveLastFactor(user, 'passkey')
  await db.delete(schema.passkeys).where(and(eq(schema.passkeys.id, id), eq(schema.passkeys.userId, user.id)))
  useLogger('two-factor').info('passkey removed', { userId: user.id })
  await audit(event, 'account.passkey_removed', userTarget(user), { name: passkey.name })
  const turnedOff = await turnOffIfNoneLeft(event, user)
  return { removed: true, twoFactor: !turnedOff && !!user.twoFactorAt }
})
