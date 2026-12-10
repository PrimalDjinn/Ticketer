import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.string().min(1).max(64) })
const query = z.object({ tickets: z.enum(['keep', 'delete']).default('keep') })

/** Admins erase someone else's account (e.g. a data-deletion request). Your own account: use the Account page. */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  const { tickets } = await getValidatedQuery(event, query.parse)
  if (id === admin.id) throw createError({ status: 409, message: 'Delete your own account from the Account page' })
  const target = await db.query.users.findFirst({ where: eq(schema.users.id, id), columns: { role: true, isGuest: true } })
  const summary = await deleteAccount(event, id, { tickets, via: 'admin', actorId: admin.id })
  // No name or email: the account was deleted to erase them (see forgetPersonInAuditLog).
  await audit(event, 'user.deleted', { type: 'user', id }, { tickets, summary, role: target?.isGuest ? 'guest' : target?.role })
  return { ok: true, summary }
})
