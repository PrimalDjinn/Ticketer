import { z } from 'zod'

const params = z.object({ token: z.string().regex(/^[0-9a-f]{64}$/) })

/** A single-use login link from `POST /api/integrations/v1/sessions`: signs the person in and opens the target. */
export default defineEventHandler(async (event) => {
  const log = useLogger('integrations')
  setResponseHeader(event, 'cache-control', 'no-store')
  setResponseHeader(event, 'referrer-policy', 'no-referrer')
  const parsed = await getValidatedRouterParams(event, (value) => params.safeParse(value))
  if (!parsed.success) return sendRedirect(event, sitePath('/auth/login?error=launch_invalid'), 302)

  // Links can't be guessed (256 bits), but an address that keeps trying unknown ones is stopped for a while.
  const failures = [authLimit('badCredential', clientAddressKey(event))]
  if (!(await checkRateLimits(failures)).allowed) {
    log.warn('login link refused', { reason: 'limited' })
    return sendRedirect(event, sitePath('/auth/login?error=launch_limited'), 302)
  }
  const result = await redeemLoginLink(parsed.data.token)
  if (!result.ok) {
    if (result.reason === 'invalid') await hitRateLimits(failures, { failures: true })
    log.warn('login link refused', { reason: result.reason })
    await auditFailedSignIn(event, { method: 'login_link', reason: result.reason })
    return sendRedirect(event, sitePath(`/auth/login?error=launch_${result.reason}`), 302)
  }
  await startSession(event, result.user)
  if (result.app) setBackLink(event, result.app, result.returnUrl)
  log.info('signed in with a login link', { appId: result.app?.id, userId: result.user.id, target: result.target })
  await audit(event, 'auth.signed_in', { type: 'user', id: result.user.id, name: result.user.email ?? displayName(result.user) }, { method: 'login_link', app: result.app ? { id: result.app.id, name: result.app.name } : undefined }, { actor: personActor(result.user) })
  return sendRedirect(event, sitePath(result.target), 302)
})
