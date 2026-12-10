import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const body = z.object({
  email: z.string().trim().toLowerCase().max(320),
  password: z.string().min(1).max(1000),
})

// Checked against for unknown emails and accounts without a password, so they take as long as a wrong password.
let dummyHash: Promise<string> | undefined

export default defineEventHandler(async (event) => {
  const { email, password } = await readValidatedBody(event, body.parse)
  // Failed attempts are counted per account and per address; the same for emails nobody uses, so a lock gives
  // nothing away.
  const limits = [authLimit('loginAccount', await emailKey(email)), authLimit('loginAddress', clientAddressKey(event))]
  await refuseWhileLimited(event, limits)

  const user = await db.query.users.findFirst({ where: eq(schema.users.email, email) })
  const ok = user?.passwordHash
    ? await verifyPassword(user.passwordHash, password)
    : await verifyPassword(await (dummyHash ??= hashPassword(randomToken())), password).then(() => false)
  if (!user || !ok) {
    useLogger('auth').warn('sign-in failed', { ip: clientIp(event) })
    // An email that matches no account isn't kept: it may be a password typed in the wrong box.
    await auditFailedSignIn(event, { method: 'password', reason: !user ? 'unknown_account' : user.passwordHash ? 'wrong_password' : 'no_password', user })
    await countFailure(event, limits)
    throw createError({ status: 401, message: 'Wrong email or password' })
  }

  await clearRateLimit(limits[0]!.key)
  if (passwordNeedsReHash(user.passwordHash!)) {
    await db.update(schema.users).set({ passwordHash: await hashPassword(password) }).where(eq(schema.users.id, user.id))
  }
  await startSession(event, user)
  await audit(event, 'auth.signed_in', { type: 'user', id: user.id, name: user.email ?? displayName(user) }, { method: 'password' }, { actor: personActor(user) })
  return toPublicUser(user)
})
