import { z } from 'zod'

/** The app actions and panels for a kind of page. Team only. */
export default defineEventHandler(async (event) => {
  await requireInternal(event)
  const { subject } = await getValidatedQuery(event, z.object({ subject: z.enum(['ticket', 'task', 'conversation']) }).parse)
  return extensionsFor(subject)
})
