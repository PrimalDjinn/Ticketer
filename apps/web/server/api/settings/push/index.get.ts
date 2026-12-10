import { count } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Settings > Push notifications: what phone pushes contain, and how they leave this server. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const [settings, [devices]] = await Promise.all([
    pushSettings(),
    db
      .select({ provider: schema.pushDevices.provider, count: count() })
      .from(schema.pushDevices)
      .groupBy(schema.pushDevices.provider)
      .then((rows) => [rows]),
  ])
  const byProvider = Object.fromEntries(devices!.map((r) => [r.provider, r.count])) as Partial<
    Record<'fcm' | 'apns' | 'unifiedpush', number>
  >
  return {
    ...settings,
    transport: pushTransport(),
    devices: { fcm: byProvider.fcm ?? 0, apns: byProvider.apns ?? 0, unifiedpush: byProvider.unifiedpush ?? 0 },
  }
})
