/**
 * Managed mode only (404 otherwise): what the workspace uses against its plan, for the control plane's seat sync.
 * Authenticated by a control token with `aud: usage`. Counts only. Contract: apps/docs/guide/managed-mode.md.
 */
export default defineEventHandler(async (event) => {
  await verifyControlRequest(event, 'usage')
  return workspaceUsage(event)
})
