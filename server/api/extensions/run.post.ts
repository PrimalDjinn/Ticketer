/**
 * Asks an app for a panel, or tells it an action, button or form was used. Panels need a team role; actions,
 * buttons and forms need staff (admins and members), since they usually change something.
 */
export default defineEventHandler(async (event) => {
  const input = await readValidatedBody(event, interactionBody.parse)
  const user = input.type === 'panel' ? await requireInternal(event) : await requireStaff(event)
  // The person must be able to see what the app is asked about.
  if (input.subject.type === 'ticket') await loadTicketFor(user, input.subject.id)
  else if (input.subject.type === 'task') await loadTask(input.subject.id)
  else await loadConversationFor(user, input.subject.id)
  return interact(event, { id: user.id, name: user.name }, input)
})
