/** Confirm a suggested duplicate. Admins and members. */
export default defineEventHandler(async (event) => {
  const user = await requireStaff(event)
  const { id, dupId } = await getValidatedRouterParams(event, duplicateParams.parse)
  const ticket = await loadTicketFor(user, id)
  await linkDuplicate(event, user, ticket, dupId)
  return duplicatesFor(ticket, user)
})
