/** Adds a link to a ticket, or updates the one with the same URL. */
export default defineEventHandler(async (event) => {
  const user = await requireStaff(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  await loadTicketFor(user, id)
  const input = await readValidatedBody(event, linkBody.parse)
  const row = await upsertLink(event, 'ticket', id, input, user.id)
  return (await linksFor('ticket', id)).find((l) => l.id === row.id)
})
