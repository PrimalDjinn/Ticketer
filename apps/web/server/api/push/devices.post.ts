import { and, eq, ne } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const appVersion = z.string().trim().max(40).optional()
const body = z.discriminatedUnion('provider', [
  z.object({
    provider: z.enum(['fcm', 'apns']),
    platform: z.enum(['android', 'ios', 'desktop']),
    token: z
      .string()
      .trim()
      .min(16)
      .max(4096)
      .regex(/^[\w:.-]+$/, 'Not a push token'),
    appVersion,
  }),
  z.object({
    provider: z.literal('unifiedpush'),
    platform: z.literal('android'),
    endpoint: z
      .url()
      .max(2000)
      .refine((v) => v.startsWith('https://'), 'UnifiedPush endpoints use https'),
    /** Web Push encryption keys (RFC 8291), when the app's UnifiedPush library made them. */
    keys: z.object({ p256dh: z.string().min(80).max(200), auth: z.string().min(16).max(64) }).optional(),
    appVersion,
  }),
])

/**
 * The desktop and mobile app registers the phone it runs on for pushes. One registration per app sign-in: a new token
 * (FCM rotates them) replaces the old one, and signing the app out removes it.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMember(event)
  const grantId = currentAppGrant(event)
  if (!grantId)
    throw createError({ status: 403, message: 'Only the desktop and mobile app registers phones for pushes' })
  const input = await readValidatedBody(event, body.parse)
  const token = input.provider === 'unifiedpush' ? input.endpoint : input.token
  if (input.provider === 'unifiedpush') {
    // The server will POST to this address: keep it off private networks like any other outgoing address.
    const problem = await webhookUrlProblem(input.endpoint)
    if (problem) throw createError({ status: 400, message: `UnifiedPush endpoint: ${problem}` })
  }
  const values = {
    userId: user.id,
    grantId,
    platform: input.platform,
    provider: input.provider,
    token,
    p256dh: input.provider === 'unifiedpush' ? (input.keys?.p256dh ?? null) : null,
    auth: input.provider === 'unifiedpush' ? (input.keys?.auth ?? null) : null,
    appVersion: input.appVersion ?? null,
  }
  await db
    .delete(schema.pushDevices)
    .where(and(eq(schema.pushDevices.grantId, grantId), ne(schema.pushDevices.token, token)))
  await db
    .insert(schema.pushDevices)
    .values(values)
    .onConflictDoUpdate({ target: schema.pushDevices.token, set: values })
  useLogger('push').info('phone registered for pushes', {
    userId: user.id,
    provider: input.provider,
    platform: input.platform,
  })
  return { ok: true, provider: input.provider }
})
