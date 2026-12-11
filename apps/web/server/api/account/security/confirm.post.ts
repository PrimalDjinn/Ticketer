import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const body = z.object({ password: z.string().min(1, 'Enter your password').max(1000) })

/** Confirms the password before a security change; good on this device for 15 minutes. */
export default defineEventHandler(async (event) => {
  const user = await requireTwoFactorAccount(event)
  const { password } = await readValidatedBody(event, body.parse)
  const limit = [authLimit('passwordChange', user.id)]
  await refuseWhileLimited(event, limit)
  const row = await db.query.users.findFirst({ where: eq(schema.users.id, user.id), columns: { passwordHash: true } })
  if (!row?.passwordHash || !(await verifyPassword(row.passwordHash, password))) {
    await countFailure(event, limit)
    throw createError({ status: 403, message: 'That password isn’t right' })
  }
  await clearRateLimit(limit[0]!.key)
  await markSessionVerified(await currentSessionId(event))
  return { ok: true, validForMinutes: REAUTH_WINDOW_MS / 60_000 }
})
