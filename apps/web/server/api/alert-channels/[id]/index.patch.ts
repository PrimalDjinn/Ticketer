import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/** Renames a channel, turns it on or off, or changes which urgent tickets it gets and how much of them. To change where it goes, add a new one. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  const input = await readValidatedBody(
    event,
    z
      .object({
        name: z.string().trim().min(1).max(80).optional(),
        enabled: z.boolean().optional(),
        tickets: z.enum(CHANNEL_TICKET_RULES).optional(),
        contentLevel: z.enum(CHANNEL_CONTENT_LEVELS).optional(),
      })
      .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to change' }).parse,
  )
  const before = await db.query.alertChannels.findFirst({ where: eq(schema.alertChannels.id, id), columns: { name: true, enabled: true, tickets: true, contentLevel: true } })
  const [row] = await db.update(schema.alertChannels).set(input).where(eq(schema.alertChannels.id, id)).returning()
  if (!row) throw createError({ status: 404, message: 'Channel not found' })
  const changes = auditChanges(before, { name: row.name, enabled: row.enabled, tickets: row.tickets, contentLevel: row.contentLevel })
  if (changes.changed?.length) await audit(event, 'alert_channel.updated', { type: 'alert_channel', id, name: row.name }, changes)
  return (await toChannelDTOs([row], { full: true }))[0]
})
