import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.coerce.number().int().positive() })

/**
 * A download link for an attachment that works without signing in for a few minutes, for the phone apps: they hand
 * files to the system browser or viewer, which has no session (server/utils/file-links.ts).
 */
export default defineEventHandler(async (event) => {
  const viewer = await withFreshRole(await requireMember(event))
  const { id } = await getValidatedRouterParams(event, params.parse)
  const file = await db.query.attachments.findFirst({ where: eq(schema.attachments.id, id) })
  if (!file || !(await attachmentVisibleTo(viewer, file))) throw createError({ status: 404, message: 'File not found' })
  return { url: await fileLinkUrl(event, file, viewer.id), expiresIn: FILE_LINK_TTL_MS / 1000 }
})
