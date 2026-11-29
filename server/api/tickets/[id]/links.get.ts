/** Links on a ticket. Team only: people outside it never see them. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  await loadTicketFor(user, id)
  return linksFor('ticket', id)
})
