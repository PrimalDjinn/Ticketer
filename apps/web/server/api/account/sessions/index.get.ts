/** The browsers signed in to this account, newest activity first; `current` marks this one. */
export default defineEventHandler(async (event): Promise<DeviceDTO[]> => {
  const user = await requireMember(event)
  if (event.context.apiUser) throw createError({ status: 403, message: 'Signed-in devices are only listed in the browser' })
  return listDevices(user.id, await currentSessionId(event))
})
