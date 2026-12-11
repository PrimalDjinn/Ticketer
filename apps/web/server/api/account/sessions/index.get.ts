/** The browsers and app sign-ins on this account, newest activity first; `current` marks the one asking. */
export default defineEventHandler(async (event): Promise<DeviceDTO[]> => {
  const user = await requireMember(event)
  const appGrant = currentAppGrant(event)
  // Access tokens and assistants can't see or end sign-ins; the app can, as the browser does.
  if (event.context.apiUser && !appGrant) throw createError({ status: 403, message: 'Signed-in devices are only listed in the browser and the app' })
  return listDevices(user.id, { sessionId: await currentSessionId(event), appGrant })
})
