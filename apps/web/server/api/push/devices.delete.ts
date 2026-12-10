import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** The app stops pushes to the phone it runs on (the person turned them off). Signing out does this too. */
export default defineEventHandler(async (event) => {
  await requireMember(event)
  const grantId = currentAppGrant(event)
  if (!grantId)
    throw createError({ status: 403, message: 'Only the desktop and mobile app registers phones for pushes' })
  const removed = await db
    .delete(schema.pushDevices)
    .where(eq(schema.pushDevices.grantId, grantId))
    .returning({ id: schema.pushDevices.id })
  return { ok: true, removed: removed.length }
})
