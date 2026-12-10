import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const body = webhookInputShape.partial().extend({ enabled: z.boolean().optional() })

/** Edits a webhook, or turns it on or off. Turning it on clears the reason it was turned off. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, webhookIdParams.parse)
  await refuseAppWebhook(id)
  const input = await readValidatedBody(event, body.parse)
  if (input.url) await checkWebhookUrl(input.url)
  const patch: Partial<typeof schema.webhooks.$inferInsert> = { ...input }
  if (input.events) patch.events = input.events.includes('*') ? ['*'] : [...new Set(input.events)]
  if (input.enabled === true) Object.assign(patch, { disabledReason: null, failingSince: null })
  const before = await db.query.webhooks.findFirst({ where: eq(schema.webhooks.id, id) })
  const [row] = await db.update(schema.webhooks).set(patch).where(eq(schema.webhooks.id, id)).returning()
  if (!row) throw createError({ status: 404, message: 'Webhook not found' })
  // The address is compared but only its name is kept: it can carry a token.
  const view = (r: typeof before) => (r ? { name: r.name, url: r.url, events: r.events, includeNotes: r.includeNotes, includeEmails: r.includeEmails, enabled: r.enabled } : null)
  const changes = auditChanges(view(before), view(row))
  if (changes.changed?.length) await audit(event, 'webhook.updated', { type: 'webhook', id, name: row.name }, changes)
  return toWebhookDTO(row)
})
