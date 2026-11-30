import { asc } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Alert channels, without their keys. Team members see names (to understand who gets paged); admins manage them. */
export default defineEventHandler(async (event) => {
  await requireInternal(event)
  return toChannelDTOs(await db.select().from(schema.alertChannels).orderBy(asc(schema.alertChannels.name)))
})
