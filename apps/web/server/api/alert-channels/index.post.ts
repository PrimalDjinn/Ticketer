import { db, schema } from 'hub:db'

/** Adds a channel. A signed webhook's secret is returned once. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const input = await readValidatedBody(event, channelBody.parse)
  await assertCanAddAlertChannel(event)
  const { stored, secret } = await encryptChannelConfig(input.config)
  const [row] = await db.insert(schema.alertChannels).values({ name: input.name, type: input.config.type, enabled: input.enabled, tickets: input.tickets, contentLevel: input.contentLevel, config: stored }).returning()
  await audit(event, 'alert_channel.created', { type: 'alert_channel', id: row!.id, name: row!.name }, { name: row!.name, type: row!.type, enabled: row!.enabled, tickets: row!.tickets, contentLevel: row!.contentLevel })
  return { channel: (await toChannelDTOs([row!], { full: true }))[0], secret: secret ?? null }
})
