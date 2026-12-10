/**
 * Managed mode only (404 otherwise): the control plane starts a whole-workspace export, or gets the one in progress.
 * Authenticated by a control token with `aud: export`. Poll `GET /api/managed/export/<id>` for the download.
 * Contract: apps/docs/guide/managed-mode.md.
 */
export default defineEventHandler(async (event) => {
  await verifyControlRequest(event, 'export')
  const { row, created } = await startWorkspaceExport(event, { via: 'control', requestedById: null })
  setResponseStatus(event, created ? 201 : 200)
  return { exportId: row.id, created, status: row.status }
})
