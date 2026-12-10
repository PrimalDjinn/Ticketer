import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.string().min(1).max(64) })

/** Admins suspend an account: no sign-in, sessions end, tokens stop working; history stays. Not yourself or the last admin. */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, id) })
  if (!user) throw createError({ status: 404, message: 'User not found' })
  return toPublicUser(await suspendUser(user, admin.id))
})
