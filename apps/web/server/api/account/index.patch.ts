import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const body = z
  .object({
    /** Empty or null: show the username instead. */
    displayName: z
      .string()
      .max(200)
      .nullable()
      .transform((v) => cleanDisplayName(v))
      .superRefine((v, ctx) => {
        const problem = v && displayNameProblem(v)
        if (problem) ctx.addIssue({ code: 'custom', message: problem })
      })
      .optional(),
    username: z.string().trim().regex(USERNAME_PATTERN, USERNAME_HINT).optional(),
    /** IANA name, e.g. `Africa/Nairobi`; null: follow the browser. */
    timeZone: z.string().trim().max(64).refine(isTimeZone, 'Choose a time zone from the list').nullable().optional(),
  })
  .refine((b) => b.displayName !== undefined || b.username !== undefined || b.timeZone !== undefined, 'Nothing to change')

/** Updates the signed-in person's display name, username or time zone. Email changes go through `/api/account/email`. */
export default defineEventHandler(async (event): Promise<AccountDTO['user']> => {
  const session = await requireMember(event)
  const input = await readValidatedBody(event, body.parse)
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, session.id) })
  if (!user) throw createError({ status: 404, message: 'Account not found' })

  if (input.username !== undefined) await changeUsername(event, user, input.username)
  const patch: Partial<typeof schema.users.$inferInsert> = {}
  if (input.displayName !== undefined) patch.displayName = input.displayName
  if (input.timeZone !== undefined) patch.timeZone = input.timeZone
  if (Object.keys(patch).length) await db.update(schema.users).set(patch).where(eq(schema.users.id, user.id))

  const updated = (await db.query.users.findFirst({ where: eq(schema.users.id, user.id) }))!
  await refreshSessionUser(event, updated)
  return toPublicUser(updated)
})
