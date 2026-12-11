/**
 * Settings → Export data: the export in progress and recent ones, each finished one with a download link that works
 * for 15 minutes. Admins only. See apps/docs/admin/export-data.md.
 */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  setResponseHeader(event, 'cache-control', 'no-store')
  const rows = await listWorkspaceExports()
  return { exports: await Promise.all(rows.map((row) => toExportDTO(event, row, admin.id))) }
})
