import { z } from 'zod'

const query = z.object({ client: z.string().max(64).optional() })

export default defineEventHandler(async (event) => {
  // The desktop and mobile apps poll with their bearer token (server/middleware/2.native-token.ts).
  const user = (event.context.apiUser as PublicUser | undefined) ?? (await requireUserSession(event)).user
  const { client } = await getValidatedQuery(event, query.parse)
  setHeader(event, 'cache-control', 'no-store')
  return poll(event, user, client)
})
