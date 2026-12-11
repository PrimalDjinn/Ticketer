import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/** Admins: revoke anyone's token. */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.string().max(40) }).parse)
  const [row] = await db.delete(schema.apiTokens).where(eq(schema.apiTokens.id, id)).returning()
  if (!row) throw createError({ status: 404, message: 'Token not found' })
  // An app sign-in's phones stop getting pushes.
  await db.delete(schema.pushDevices).where(eq(schema.pushDevices.grantId, row.id))
  useLogger('api').info('token revoked by an admin', { prefix: row.keyPrefix, owner: row.userId, by: admin.id })
  const owner = await db.query.users.findFirst({ where: eq(schema.users.id, row.userId), columns: { id: true, name: true, isGuest: true } })
  await audit(event, 'token.revoked', { type: 'token', id: row.id, name: row.name }, { name: row.name, prefix: row.keyPrefix, scopes: row.scopes, owner: { id: row.userId, name: displayName(owner) } })
  return { ok: true }
})
