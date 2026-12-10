/**
 * Managed mode only (404 otherwise): the workspace's recent exports (newest first, at most 10), each finished one with
 * a download link that works for 15 minutes. Authenticated by a control token with `aud: export`.
 * Contract: apps/docs/guide/managed-mode.md.
 */
export default defineEventHandler(async (event) => {
  await verifyControlRequest(event, 'export')
  const rows = await listWorkspaceExports()
  return {
    exports: await Promise.all(rows.map((row) => controlExportDTO(event, row))),
  }
})
