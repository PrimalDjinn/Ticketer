import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Removes the profile picture; initials show again. */
export default defineEventHandler(async (event) => {
  const session = await requireMember(event)
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, session.id) })
  if (!user) throw createError({ status: 404, message: 'Account not found' })
  await removeAvatar(user)
  const updated = { ...user, avatarKey: null }
  await refreshSessionUser(event, updated)
  return toPublicUser(updated)
})
