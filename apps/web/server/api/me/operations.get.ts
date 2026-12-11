import { and, count, eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/**
 * Counts for the sidebar's Operations badges (team only): monitors that are down, and open pages nobody has
 * acknowledged yet (held, acknowledged and resolved pages don't count).
 */
export default defineEventHandler(async (event): Promise<{ down: number; pages: number }> => {
  await requireInternal(event)
  const [[down], [pages]] = await Promise.all([
    db
      .select({ n: count() })
      .from(schema.monitors)
      .where(and(eq(schema.monitors.enabled, true), eq(schema.monitors.state, 'down'))),
    db.select({ n: count() }).from(schema.pages).where(eq(schema.pages.state, 'open')),
  ])
  return { down: down?.n ?? 0, pages: pages?.n ?? 0 }
})
