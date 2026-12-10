/** Signs out every other browser ("Sign out everywhere else"). This one stays signed in. */
export default defineEventHandler(async (event) => {
  const user = await requireMember(event)
  if (event.context.apiUser) throw createError({ status: 403, message: 'Sign devices out from the browser' })
  const current = await currentSessionId(event)
  const count = await revokeSessions(user.id, { except: current })
  useLogger('auth').info('signed out other devices', { userId: user.id, count })
  return { count }
})
