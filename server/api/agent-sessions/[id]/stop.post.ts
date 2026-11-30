/** Stops an agent session: staff can end one that's stuck or no longer wanted. The app hears `agent.session.stopped`. */
export default defineEventHandler(async (event) => {
  const user = await requireStaff(event)
  const { id } = await getValidatedRouterParams(event, sessionParams.parse)
  return stopSession(event, id, user)
})
