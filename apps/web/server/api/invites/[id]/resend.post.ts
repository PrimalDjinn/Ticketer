import { and, eq, isNull } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Issues a fresh link (the old one stops working), restarts the expiry and emails it again. */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  const invite = await db.query.invites.findFirst({ where: and(eq(schema.invites.id, id), isNull(schema.invites.acceptedAt)) })
  if (!invite) throw createError({ status: 404, message: 'Invitation not found' })
  // An expired invitation comes back to life: it uses a seat (or viewer) again on a managed plan.
  await assertRoleWithinPlan(event, invite.role, { pendingInvites: true, excludeInviteId: invite.id })
  const issued = await issueInvite(event, { id: invite.id, email: invite.email, role: invite.role }, admin)
  await audit(event, 'invite.resent', { type: 'invite', id: invite.id, name: invite.email }, { role: invite.role })
  return issued
})
