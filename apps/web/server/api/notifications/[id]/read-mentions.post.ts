import { and, eq, isNull, sql } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Clear the unread mentions represented by one Home row, including comments on the same subject. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  const n = schema.notifications
  const anchor = await db.query.notifications.findFirst({
    where: and(eq(n.id, id), eq(n.userId, user.id), eq(n.type, 'mention')),
  })
  if (!anchor) throw createError({ status: 404, message: 'Mention not found' })
  const subject = anchor.link?.split('#')[0]
  await db
    .update(n)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(n.userId, user.id),
        eq(n.type, 'mention'),
        isNull(n.readAt),
        subject
          ? sql`(case when instr(${n.link}, '#') > 0 then substr(${n.link}, 1, instr(${n.link}, '#') - 1) else ${n.link} end) = ${subject}`
          : eq(n.id, id),
      ),
    )
  return { ok: true }
})
