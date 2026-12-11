import { blob } from 'hub:blob'

/**
 * The one place new blobs are written. In managed mode every new blob goes under the workspace's prefix
 * (`<NUXT_WORKSPACE_ID>/…`), so workspaces sharing a bucket never mix and feature code can't forget it. Self-hosted:
 * the pathname as given.
 *
 * Returns the stored pathname: save that, and use it unchanged to read or delete the blob later (older rows without a
 * prefix keep working).
 */
export async function putBlob(
  pathname: string,
  body: Parameters<typeof blob.put>[1],
  options?: Parameters<typeof blob.put>[2],
) {
  const m = managedConfig()
  if (m.managed && !m.workspaceId)
    throw createError({ status: 500, message: 'Storage is not set up: NUXT_WORKSPACE_ID is missing' })
  const key = managedBlobKey(m.managed ? m.workspaceId : null, pathname)
  await blob.put(key, body, options)
  return key
}

/** The name a stored blob is served under: its pathname without the workspace prefix (`avatars/…`, `branding/…`). */
export function unprefixedBlobPath(pathname: string) {
  const m = managedConfig()
  return m.managed && m.workspaceId && pathname.startsWith(`${m.workspaceId}/`)
    ? pathname.slice(m.workspaceId.length + 1)
    : pathname
}

/** Where a blob served under `pathname` (e.g. `avatars/x.png`) is stored: prefixed in managed mode, else as-is. */
export function storedBlobPath(pathname: string) {
  const m = managedConfig()
  return m.managed && m.workspaceId ? managedBlobKey(m.workspaceId, pathname) : pathname
}
