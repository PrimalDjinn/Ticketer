import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.string().min(1).max(64) })

/** Admins lift a suspension: the person can sign in again. Their old sessions stay signed out. */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, id) })
  if (!user || user.isGuest || user.botAppId) throw createError({ status: 404, message: 'User not found' })
  const reactivated = await reactivateUser(user, admin.id)
  await audit(event, 'user.reactivated', { type: 'user', id: user.id, name: user.email ?? displayName(user) })
  return toPublicUser(reactivated)
})
