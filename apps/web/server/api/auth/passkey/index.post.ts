import { z } from 'zod'

const body = z.object({ response: authenticationResponseShape })

/**
 * Signs in with a passkey alone. The passkey must have verified the person (PIN, fingerprint or face), so it counts as
 * both factors. In single sign-on only mode it is, like a password, kept for admins.
 */
export default defineEventHandler(async (event) => {
  const { response } = await readValidatedBody(event, body.parse)
  const failures = [authLimit('passkeyFailures', clientAddressKey(event))]
  await refuseWhileLimited(event, failures)
  const result = await verifyPasskey(event, 'sign_in', response, null)
  if (!result || !canUseTwoFactor(result.user)) {
    await auditFailedSignIn(event, { method: 'passkey', reason: 'passkey_refused', user: result?.user })
    await countFailure(event, failures)
    throw createError({ status: 401, message: 'That passkey didn’t work. Try again, or sign in with your password.' })
  }
  const { user } = result
  const oidc = await oidcConfig(event)
  if (oidc.only && user.role !== 'admin') throw createError({ status: 403, message: `Sign in with ${oidc.name}` })
  await startSession(event, user, { verified: true })
  await audit(event, 'auth.signed_in', userTarget(user), { method: 'passkey' }, { actor: personActor(user) })
  return toPublicUser(user)
})
