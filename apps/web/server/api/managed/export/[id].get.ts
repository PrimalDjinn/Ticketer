import { z } from 'zod'

const params = z.object({ id: z.string().regex(/^exp_[0-9a-z]{26}$/) })

/**
 * Managed mode only (404 otherwise): an export's progress and, once finished, a download link that works for 15 minutes,
 * plus the archive's key in the bucket. Authenticated by a control token with `aud: export`.
 * Contract: apps/docs/guide/managed-mode.md.
 */
export default defineEventHandler(async (event) => {
  await verifyControlRequest(event, 'export')
  const { id } = await getValidatedRouterParams(event, params.parse)
  const row = await findWorkspaceExport(id)
  if (!row) throw createError({ status: 404, message: 'No such export', data: { code: 'not_found' } })
  const dto = await toExportDTO(event, row, 'control')
  return { ...dto, exportId: dto.id, key: dto.download ? row.pathname : null }
})
