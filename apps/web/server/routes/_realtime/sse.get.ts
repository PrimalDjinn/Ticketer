import { z } from 'zod'

const query = z.object({ ticket: z.string().max(200).optional() })

export default defineEventHandler(async (event) => {
  // The desktop and mobile apps bring a one-time ticket (server/api/realtime/ticket.post.ts) instead of a cookie.
  const { ticket } = await getValidatedQuery(event, query.parse)
  if (ticket) {
    const user = await realtimeTicketUser(ticket, { consume: true })
    if (!user) throw createError({ status: 401, message: 'Unauthorized' })
    return openEventStream(event, user)
  }
  const { user } = await requireUserSession(event)
  return openEventStream(event, user)
})
