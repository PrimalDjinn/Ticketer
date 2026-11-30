import { z } from 'zod'

/** People who can be assigned or mentioned on tasks. `?agents=assignable` adds apps that can be assigned work. */
export default defineEventHandler(async (event) => {
  await requireInternal(event)
  const { agents } = await getValidatedQuery(event, z.object({ agents: z.enum(['assignable']).optional() }).parse)
  const people: PublicUser[] = await members()
  return agents ? [...people, ...(await agentUsers('assignable'))] : people
})
