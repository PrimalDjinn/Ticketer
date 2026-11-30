import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Removes a link from a ticket or task. */
export default defineEventHandler(async (event) => {
  await requireStaff(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  const link = await db.query.externalLinks.findFirst({ where: eq(schema.externalLinks.id, id) })
  if (!link) throw createError({ status: 404, message: 'Link not found' })
  requireApiScope(event, link.subjectType === 'ticket' ? 'tickets:write' : 'tasks:write')
  await db.delete(schema.externalLinks).where(eq(schema.externalLinks.id, id))
  return { ok: true }
})
