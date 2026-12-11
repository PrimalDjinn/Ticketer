import { and, desc, eq, inArray, lt } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const query = z.object({
  /** `active`: held, open or acknowledged. */
  state: z.enum(['active', 'all', ...PAGE_STATES]).default('active'),
  subjectType: z.enum(['ticket', 'monitor']).optional(),
  subjectId: z.string().max(20).optional(),
  before: z.string().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

/** Pages, newest first: all of them or one subject's. Team only. */
export default defineEventHandler(async (event) => {
  await requireInternal(event)
  const q = await getValidatedQuery(event, query.parse)
  const rows = await db
    .select()
    .from(schema.pages)
    .where(
      and(
        q.state === 'active'
          ? inArray(schema.pages.state, ['held', 'open', 'acknowledged'])
          : q.state === 'all'
            ? undefined
            : eq(schema.pages.state, q.state),
        q.subjectType ? eq(schema.pages.subjectType, q.subjectType) : undefined,
        q.subjectId ? eq(schema.pages.subjectId, q.subjectId) : undefined,
        q.before ? lt(schema.pages.id, q.before) : undefined,
      ),
    )
    .orderBy(desc(schema.pages.id))
    .limit(q.limit)
  return toPageDTOs(rows)
})
