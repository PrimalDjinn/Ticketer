import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.coerce.number().int().positive() })

/** Unlinks someone's channel (a lost phone, someone who left). They're told in the app. */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  const [row] = await db.delete(schema.userChannels).where(eq(schema.userChannels.id, id)).returning()
  if (!row) throw createError({ status: 404, message: 'Channel not found' })
  if (row.userId !== admin.id)
    await notify(
      event,
      row.userId,
      {
        type: 'paging',
        message: `An admin unlinked your ${row.provider === 'telegram' ? 'Telegram' : 'ntfy'} channel (${row.displayName}) from paging.`,
        link: '/account#paging',
      },
      { push: false },
    )
  publishChannelsChanged(event, row.userId)
  await audit(
    event,
    'paging.link_removed',
    { type: 'user', id: row.userId, name: row.displayName },
    { provider: row.provider },
  )
  return { ok: true }
})
