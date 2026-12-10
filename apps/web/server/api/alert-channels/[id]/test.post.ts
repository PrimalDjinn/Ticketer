import { z } from 'zod'

/** Sends a test alert through the channel: a monitor alert, or an urgent ticket page at the channel's content level. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  const { kind } = await readValidatedBody(event, z.object({ kind: z.enum(['monitor', 'ticket']).default('monitor') }).default({ kind: 'monitor' }).parse)
  await testChannel(event, id, kind)
  return { ok: true }
})
