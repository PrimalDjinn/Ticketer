/** What AI triage proposed for a ticket. Team only. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  await loadTicketFor(user, id)
  return suggestionsFor(id)
})
