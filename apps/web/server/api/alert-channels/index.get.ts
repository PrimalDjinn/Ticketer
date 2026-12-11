import { asc } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * Alert channels. Admins manage them and see where each goes and why a delivery failed; the rest of the team sees
 * names, kinds and whether they work (Paging > Where alerts go), never recipients, numbers, addresses or errors.
 */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const rows = await db.select().from(schema.alertChannels).orderBy(asc(schema.alertChannels.name))
  return toChannelDTOs(rows, { full: user.role === 'admin' })
})
