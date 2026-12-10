/** Signs out every other browser and app sign-in ("Sign out everywhere else"). The one asking stays signed in. */
export default defineEventHandler(async (event) => {
  const user = await requireMember(event)
  const appGrant = currentAppGrant(event)
  if (event.context.apiUser && !appGrant) throw createError({ status: 403, message: 'Sign devices out from the browser or the app' })
  const current = await currentSessionId(event)
  const count = (await revokeSessions(user.id, { except: current })) + (await revokeAppGrants(user.id, { except: appGrant }))
  useLogger('auth').info('signed out other devices', { userId: user.id, count })
  await audit(event, 'account.devices_signed_out', { type: 'user', id: user.id, name: displayName(user) }, { count, current: false })
  return { count }
})
