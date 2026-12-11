import { and, count, eq, isNull } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** How many of the signed-in person's notifications are unread: the bell's count. The list itself stops at 50. */
export default defineEventHandler(async (event): Promise<{ count: number }> => {
  const user = await requireUser(event)
  const [row] = await db
    .select({ n: count() })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt)))
  setHeader(event, 'cache-control', 'no-store')
  return { count: row?.n ?? 0 }
})
