import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/** What an admin sets on a webhook (Settings → Webhooks). */
export const webhookInputShape = z.object({
  name: z.string().trim().min(1, 'Name the webhook').max(80),
  url: z.string().trim().max(2000).url('Enter the full address, starting with https://'),
  /** Event types, or ['*'] for all, including types added later. */
  events: z.array(z.union([z.literal('*'), z.enum(WEBHOOK_EVENTS)])).min(1, 'Choose at least one event'),
  includeNotes: z.boolean().default(false),
  includeEmails: z.boolean().default(false),
})

export async function checkWebhookUrl(url: string) {
  const problem = await webhookUrlProblem(url)
  if (problem) throw createError({ status: 400, message: problem })
}

export const webhookIdParams = z.object({ id: z.string().max(40) })

/** An app's webhook changes with the app's manifest, not here. */
export async function refuseAppWebhook(id: string) {
  const hook = await db.query.webhooks.findFirst({ where: eq(schema.webhooks.id, id), columns: { appId: true } })
  if (hook?.appId) throw createError({ status: 409, message: 'This webhook belongs to an app. Change it in Settings → Apps.' })
}
