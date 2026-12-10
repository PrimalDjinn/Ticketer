import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const body = z.object({
  email: z.email().transform((v) => v.trim().toLowerCase()),
  /** The current password, so a borrowed session can't take over the account. */
  password: z.string().min(1, 'Enter your current password').max(200),
})

/** Asks to change the account's email: a link goes to the new address, and the change happens when it's opened. */
export default defineEventHandler(async (event) => {
  const session = await requireMember(event)
  const input = await readValidatedBody(event, body.parse)
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, session.id) })
  if (!user) throw createError({ status: 404, message: 'Account not found' })
  const blocker = await emailChangeBlocker(event, user)
  if (blocker) throw createError({ status: 400, message: blocker })
  if (!(await verifyPassword(user.passwordHash!, input.password))) throw createError({ status: 403, message: 'Your current password is not right' })
  const { sent } = await requestEmailChange(event, user, input.email)
  return { pendingEmail: input.email, sent }
})
