/** Accept or dismiss a suggestion. The page applies an accepted one as the person (a normal ticket change). */
export default defineEventHandler(async (event) => {
  const user = await requireStaff(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  const { state } = await readValidatedBody(event, suggestionDecision.parse)
  const row = await decideSuggestion(id, user.id, state)
  const suggestions = await suggestionsFor(row.ticketId)
  publish(event, channels.members, { type: 'ai.suggestions', body: { ticketId: row.ticketId, suggestions } })
  return suggestions
})
