import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** The signed-in person's account page: profile, how they confirm a deletion, and what it would remove. */
export default defineEventHandler(async (event): Promise<AccountDTO & { emailChange: { blocker: string | null } }> => {
  const session = await requireMember(event)
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, session.id) })
  if (!user) throw createError({ status: 404, message: 'Account not found' })
  const [blocker, preview, pendingEmail, emailBlocker] = await Promise.all([deletionBlocker(user), deletionPreview(user.id), pendingEmailChange(user.id), emailChangeBlocker(event, user)])
  return {
    user: toPublicUser(user),
    displayName: user.displayName,
    timeZone: user.timeZone,
    createdAt: user.createdAt,
    hasPassword: !!user.passwordHash,
    pendingEmail,
    emailChange: { blocker: emailBlocker },
    deletion: { blocker, ...preview },
  }
})
