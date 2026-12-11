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
  // Suspended people don't use a seat; coming back does (managed plans).
  if (user.suspendedAt) await assertRoleWithinPlan(event, user.role, { userId: user.id })
  const reactivated = await reactivateUser(user, admin.id)
  await audit(event, 'user.reactivated', { type: 'user', id: user.id, name: user.email ?? displayName(user) })
  return toPublicUser(reactivated)
})
