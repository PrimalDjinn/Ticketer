import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Account > Security: two-factor sign-in, recovery codes and passkeys. */
export default defineEventHandler(async (event) => {
  const session = await requireMember(event)
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, session.id) })
  if (!user) throw createError({ status: 401, message: 'Please sign in to continue' })
  return securityOverview(user)
})
