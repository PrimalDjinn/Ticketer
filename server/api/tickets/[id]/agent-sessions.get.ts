/** Agent sessions on a ticket, newest first. Team only. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  await loadTicketFor(user, id)
  return sessionsFor({ type: 'ticket', id })
})
