import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Admins: whether the team must use two-factor sign-in, and how many team members haven't set it up. */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const me = await db.query.users.findFirst({
    where: eq(schema.users.id, admin.id),
    columns: { twoFactorAt: true, passwordHash: true },
  })
  return {
    required: await twoFactorRequired(),
    withoutTwoFactor: await teamWithoutTwoFactor(),
    /** Whether the admin making the change has it on (needed to require it, so they aren't locked out). */
    selfEnabled: !!me?.twoFactorAt || !me?.passwordHash,
  }
})
