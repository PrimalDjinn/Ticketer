import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Sends a test notification to every browser the signed-in person turned push on in, and to their phones. */
export default defineEventHandler(async (event) => {
  const user = await requireMember(event)
  const [subs, devices] = await Promise.all([db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, user.id)), devicesOf(user.id)])
  if (!subs.length && !devices.length) throw createError({ status: 400, message: 'Push notifications are not on in any browser or phone yet' })
  const appName = brandName(await readBranding(), event)
  const results = await Promise.all(
    subs.map((sub) => sendPush(sub, { title: appName, body: 'Push notifications work.', link: '/account', tag: 'test' }, { subject: siteOrigin(event) })),
  )
  const gone = subs.filter((_, i) => results[i] === 'gone').map((s) => s.id)
  for (const id of gone) await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, id))
  const server = publicRoot(event)
  const phones = await sendToDevices(
    event,
    devices.map((device) => ({ device, content: { title: appName, body: 'Push notifications work.', link: '/account', server, tag: 'test' } })),
  )
  return {
    sent: results.filter((r) => r === 'sent').length + phones.sent,
    failed: results.filter((r) => r === 'failed').length + phones.failed,
    removed: gone.length + phones.removed,
  }
})
