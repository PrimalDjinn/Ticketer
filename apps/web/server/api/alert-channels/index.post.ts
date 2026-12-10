import { db, schema } from 'hub:db'

/** Adds a channel. A signed webhook's secret is returned once. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const input = await readValidatedBody(event, channelBody.parse)
  const { stored, secret } = await encryptChannelConfig(input.config)
  const [row] = await db.insert(schema.alertChannels).values({ name: input.name, type: input.config.type, enabled: input.enabled, config: stored }).returning()
  return { channel: (await toChannelDTOs([row!]))[0], secret: secret ?? null }
})
