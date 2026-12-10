import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.string().regex(/^pg_[0-9a-z]{26}$/) })

/** One page and its timeline: why it opened, every delivery, reminders, escalation, who acknowledged it. Team only. */
export default defineEventHandler(async (event) => {
  await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  const row = await db.query.pages.findFirst({ where: eq(schema.pages.id, id) })
  if (!row) throw createError({ status: 404, message: 'Page not found' })
  const [page] = await toPageDTOs([row])
  return { page: page!, timeline: await pageTimeline(id) }
})
