import { z } from 'zod'

const params = z.object({ token: z.string().regex(/^[0-9a-f]{64}$/) })

/** The one-time sign-in link from `POST /api/managed/owner` (managed mode): signs the owner in and opens the app. */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'no-store')
  setResponseHeader(event, 'referrer-policy', 'no-referrer')
  if (!isManaged(event)) throw createError({ status: 404, message: 'Not found' })
  const parsed = await getValidatedRouterParams(event, (value) => params.safeParse(value))
  if (!parsed.success) return sendRedirect(event, sitePath('/auth/login?error=owner_link_invalid'), 302)
  const failures = [authLimit('badCredential', clientAddressKey(event))]
  if (!(await checkRateLimits(failures)).allowed)
    return sendRedirect(event, sitePath('/auth/login?error=launch_limited'), 302)
  const result = await redeemOwnerLink(parsed.data.token)
  if (!result.ok) {
    if (result.reason === 'invalid') await hitRateLimits(failures, { failures: true })
    await auditFailedSignIn(event, { method: 'owner_link', reason: result.reason })
    return sendRedirect(
      event,
      sitePath(
        `/auth/login?error=${result.reason === 'suspended' ? 'launch_suspended' : `owner_link_${result.reason}`}`,
      ),
      302,
    )
  }
  // No second factor, like integration login links: the hosting service's control plane authenticated the owner, and
  // the link is single-use and expires in 10 minutes (docs/admin/two-factor.md). Not a recent verification either:
  // two-factor and passkey changes still ask for the password.
  await startSession(event, result.user)
  await audit(
    event,
    'auth.signed_in',
    { type: 'user', id: result.user.id, name: result.user.email ?? displayName(result.user) },
    { method: 'owner_link' },
    { actor: personActor(result.user) },
  )
  return sendRedirect(event, sitePath('/'), 302)
})
