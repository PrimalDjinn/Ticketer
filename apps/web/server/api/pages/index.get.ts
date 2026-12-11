import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const query = z.object({
  /**
   * `waiting`: nobody has acknowledged them yet (open or held), critical first: Paging's default view, so an older
   * critical page can't drop off the list while the badge counts it. `active`: held, open or acknowledged.
   */
  state: z.enum(['waiting', 'active', 'all', ...PAGE_STATES]).default('active'),
  subjectType: z.enum(['ticket', 'monitor']).optional(),
  subjectId: z.string().max(20).optional(),
  before: z.string().max(40).optional(),
  /** Paging's Load more asks for a longer list (50 more at a time). */
  limit: z.coerce.number().int().min(1).max(500).default(50),
})

/** Pages, newest first (critical first for `waiting`): all of them or one subject's. Team only. */
export default defineEventHandler(async (event) => {
  await requireInternal(event)
  const q = await getValidatedQuery(event, query.parse)
  const rows = await db
    .select()
    .from(schema.pages)
    .where(
      and(
        q.state === 'waiting'
          ? inArray(schema.pages.state, ['held', 'open'])
          : q.state === 'active'
          ? inArray(schema.pages.state, ['held', 'open', 'acknowledged'])
          : q.state === 'all'
            ? undefined
            : eq(schema.pages.state, q.state),
        q.subjectType ? eq(schema.pages.subjectType, q.subjectType) : undefined,
        q.subjectId ? eq(schema.pages.subjectId, q.subjectId) : undefined,
        q.before ? lt(schema.pages.id, q.before) : undefined,
      ),
    )
    .orderBy(
      ...(q.state === 'waiting'
        ? [sql`case when ${schema.pages.severity} = 'critical' then 0 else 1 end`, desc(schema.pages.id)]
        : [desc(schema.pages.id)]),
    )
    .limit(q.limit)
  return toPageDTOs(rows)
})
