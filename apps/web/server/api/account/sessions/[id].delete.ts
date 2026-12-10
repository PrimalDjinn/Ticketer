import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.string().min(1).max(64) })

/** Signs out one browser or app sign-in. Signing out this browser also clears its cookie. */
export default defineEventHandler(async (event) => {
  const user = await requireMember(event)
  const appGrant = currentAppGrant(event)
  if (event.context.apiUser && !appGrant) throw createError({ status: 403, message: 'Sign devices out from the browser or the app' })
  const { id } = await getValidatedRouterParams(event, params.parse)
  let current: boolean
  if (id.startsWith(APP_DEVICE_PREFIX)) {
    const grant = id.slice(APP_DEVICE_PREFIX.length)
    const [ended] = await db
      .delete(schema.apiTokens)
      .where(and(eq(schema.apiTokens.id, grant), eq(schema.apiTokens.userId, user.id), eq(schema.apiTokens.clientId, NATIVE_APP.clientId)))
      .returning({ id: schema.apiTokens.id })
    if (!ended) throw createError({ status: 404, message: 'Device not found' })
    await db.delete(schema.pushDevices).where(eq(schema.pushDevices.grantId, grant))
    current = grant === appGrant
  } else {
    const [ended] = await db
      .update(schema.sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.sessions.id, id), eq(schema.sessions.userId, user.id), isNull(schema.sessions.revokedAt)))
      .returning({ id: schema.sessions.id })
    if (!ended) throw createError({ status: 404, message: 'Device not found' })
    current = id === (await currentSessionId(event))
    if (current) await clearUserSession(event)
  }
  await audit(event, 'account.devices_signed_out', { type: 'user', id: user.id, name: displayName(user) }, { count: 1, current })
  return { ok: true, current }
})
