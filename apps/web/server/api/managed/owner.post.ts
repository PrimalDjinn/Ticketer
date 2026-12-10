import { z } from 'zod'

const body = z.object({ token: z.string().trim().min(20).max(8192) })

/**
 * Managed mode only (404 otherwise): the control plane creates or recovers the workspace owner with a signed token and
 * gets a one-time sign-in link back. Contract: apps/docs/guide/managed-mode.md.
 */
export default defineEventHandler(async (event) => {
  if (!isManaged(event)) throw createError({ status: 404, message: 'Not found' })
  setResponseHeader(event, 'cache-control', 'no-store')
  // Tokens are signed, but an address that keeps sending bad ones is slowed down.
  const failures = [authLimit('badCredential', clientAddressKey(event))]
  await refuseWhileLimited(event, failures)
  const { token } = await readValidatedBody(event, body.parse)
  try {
    return await bootstrapOwner(event, token)
  } catch (error) {
    if ((error as { data?: { code?: string } }).data?.code === 'invalid_token') await countFailure(event, failures)
    throw error
  }
})
