import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.string().min(1).max(64) })
const body = z
  .object({
    role: z.enum(USER_ROLES).optional(),
    /** Empty or null: show their username. Admins can't change someone's username, email or password. */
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
  })
  .refine((b) => b.role !== undefined || b.displayName !== undefined, 'Nothing to change')

/** Admins change someone's role or display name. */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  const input = await readValidatedBody(event, body.parse)

  const current = await db.query.users.findFirst({ where: and(eq(schema.users.id, id), eq(schema.users.isGuest, false)) })
  if (!current || current.botAppId) throw createError({ status: 404, message: 'User not found' })
  if (input.role !== undefined && input.role !== 'admin' && current.role === 'admin' && !(await keepsAnActiveAdmin(id))) {
    throw createError({ status: 400, message: 'Keep at least one admin who can sign in' })
  }
  // Moving someone into a seat (admin or member) or a viewer place is limited on managed plans. Suspended people use
  // neither until reactivated.
  if (input.role !== undefined && !current.suspendedAt && limitForRole(input.role) && limitForRole(input.role) !== limitForRole(current.role)) {
    await assertRoleWithinPlan(event, input.role, { userId: id })
  }
  const [user] = await db
    .update(schema.users)
    .set({ ...(input.role !== undefined && { role: input.role }), ...(input.displayName !== undefined && { displayName: input.displayName }) })
    .where(eq(schema.users.id, id))
    .returning()
  const target = { type: 'user', id: user!.id, name: user!.email ?? displayName(user!) }
  if (input.role !== undefined && current.role !== input.role) {
    await audit(event, 'user.role_changed', target, { changed: ['role'], before: { role: current.role }, after: { role: input.role } })
  }
  if (input.displayName !== undefined && current.displayName !== input.displayName) {
    useLogger('account').info('display name changed by an admin', { userId: id, by: admin.id })
    await audit(event, 'user.display_name_changed', target, { changed: ['displayName'], before: { displayName: current.displayName }, after: { displayName: input.displayName } })
  }
  if (user!.id === admin.id) await refreshSessionUser(event, user!)
  return toPublicUser(user!)
})
