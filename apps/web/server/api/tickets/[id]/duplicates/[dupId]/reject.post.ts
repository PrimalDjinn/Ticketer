/** "This is a different problem": the reporter, for a link AI made, or the team. */
export default defineEventHandler(async (event) => {
  const user = await ticketViewer(event)
  const { id, dupId } = await getValidatedRouterParams(event, duplicateParams.parse)
  const ticket = await loadTicketFor(user, id)
  await rejectDuplicate(event, user, ticket, dupId)
  return duplicatesFor(ticket, user)
})
