import { z } from 'zod'

/** Summarise a ticket for the team. Cached until the thread changes; `refresh` asks again. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  const { refresh } = await readValidatedBody(event, z.object({ refresh: z.boolean().default(false) }).parse)
  const ticket = await loadTicketFor(user, id)
  return summarise(event, user, ticket, refresh)
})
