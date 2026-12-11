/** Settings → Export data → Export: starts an export of the whole workspace, or returns the one in progress. Admins only. */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const { row, created } = await startWorkspaceExport(event, { via: 'admin', requestedById: admin.id })
  setResponseStatus(event, created ? 201 : 200)
  return { export: await toExportDTO(event, row, admin.id), created }
})
