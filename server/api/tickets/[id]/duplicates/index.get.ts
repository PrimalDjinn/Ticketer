/** Duplicates around a ticket: what it may duplicate, and what duplicates it. Filtered to what the viewer may see. */
export default defineEventHandler(async (event) => {
  const user = await ticketViewer(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  const ticket = await loadTicketFor(user, id)
  return duplicatesFor(ticket, user)
})
