import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.string().regex(/^exp_[0-9a-z]{26}$/), name: z.string().max(200) })
const query = z.object({ t: z.string().max(200) })

/**
 * Downloads a finished workspace export with a signed link from Settings → Export data or the control plane
 * (server/utils/exports.ts). The link stands in for the admin (re-checked here) or the control plane, for 15 minutes.
 * Streamed from storage, never loaded whole.
 */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, params.parse)
  const { t } = await getValidatedQuery(event, query.parse)
  const subject = await exportLinkSubject(id, t)
  if (!subject)
    throw createError({
      status: 403,
      message: 'This download link has expired. Get a new one from Settings → Export data.',
    })
  let actor: AuditActor = { type: 'system', id: null, name: 'Hosting service' }
  if (subject !== 'control') {
    const user = await db.query.users.findFirst({ where: eq(schema.users.id, subject) })
    if (!user || user.role !== 'admin' || user.isGuest || user.suspendedAt)
      throw createError({ status: 403, message: 'Only admins can download exports' })
    actor = personActor(user)
  }
  const row = await findWorkspaceExport(id)
  if (!row || row.status !== 'done' || !row.expiresAt || row.expiresAt.getTime() <= Date.now())
    throw createError({ status: 404, message: 'This export is no longer available' })
  const stream = await openExportStream(event, row.pathname)
  if (!stream) throw createError({ status: 404, message: 'This export is no longer available' })
  await audit(
    event,
    'workspace.export_downloaded',
    { type: 'export', id: row.id },
    { via: subject === 'control' ? 'control' : 'admin' },
    { actor },
  )
  setHeaders(event, {
    'content-type': 'application/zip',
    'content-length': stream.size,
    'content-disposition': `attachment; filename="${exportFileName(row)}"`,
    'cache-control': 'private, no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
  })
  return stream.body
})
