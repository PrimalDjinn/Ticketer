import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.string().min(1).max(64) })

/** Signs out one browser. Signing out this one also clears its cookie. */
export default defineEventHandler(async (event) => {
  const user = await requireMember(event)
  if (event.context.apiUser) throw createError({ status: 403, message: 'Sign devices out from the browser' })
  const { id } = await getValidatedRouterParams(event, params.parse)
  const [ended] = await db
    .update(schema.sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.sessions.id, id), eq(schema.sessions.userId, user.id), isNull(schema.sessions.revokedAt)))
    .returning({ id: schema.sessions.id })
  if (!ended) throw createError({ status: 404, message: 'Device not found' })
  const current = id === (await currentSessionId(event))
  if (current) await clearUserSession(event)
  await audit(event, 'account.devices_signed_out', { type: 'user', id: user.id, name: displayName(user) }, { count: 1, current })
  return { ok: true, current }
})
