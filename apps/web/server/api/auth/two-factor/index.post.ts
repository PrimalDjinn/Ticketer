import { z } from 'zod'

const body = z
  .object({
    token: z.string().min(20).max(2000),
    /** A 6-digit code from the authenticator app, or a recovery code. */
    code: z.string().trim().min(6).max(32).optional(),
    passkey: authenticationResponseShape.optional(),
  })
  .refine((b) => !!b.code !== !!b.passkey, 'Send either a code or a passkey')

/**
 * The second sign-in step: the challenge from POST /api/auth/login (or a password reset) with a code from the
 * authenticator app, a recovery code, or a passkey. Wrong answers are counted per account and per address, and lock
 * like wrong passwords do.
 */
export default defineEventHandler(async (event) => {
  const input = await readValidatedBody(event, body.parse)
  const { user, via } = await redeemChallenge(input.token)
  const limits = [authLimit('twoFactorAccount', user.id), authLimit('twoFactorAddress', clientAddressKey(event))]
  await refuseWhileLimited(event, limits)

  let method: 'authenticator' | 'recovery_code' | 'passkey'
  let failure: string | null = null
  let recoveryCodesLeft: number | null = null
  if (input.passkey) {
    method = 'passkey'
    const result = await verifyPasskey(event, 'second_factor', input.passkey, user.id)
    if (!result) failure = 'passkey_refused'
  } else if (looksLikeRecoveryCode(input.code!)) {
    method = 'recovery_code'
    recoveryCodesLeft = await useRecoveryCode(user.id, input.code!)
    if (recoveryCodesLeft === null) failure = 'wrong_code'
  } else {
    method = 'authenticator'
    const result = await checkAuthenticatorCode(user.id, input.code!)
    if (result !== 'ok') failure = result === 'reused' ? 'code_reused' : 'wrong_code'
  }

  if (failure) {
    useLogger('auth').warn('second sign-in step failed', { userId: user.id, method, reason: failure })
    await auditFailedSignIn(event, { action: 'auth.two_factor_failed', method, reason: failure, user })
    await countFailure(event, limits)
    const message =
      failure === 'code_reused'
        ? 'That code was already used. Wait for the next one.'
        : failure === 'passkey_refused'
          ? 'That passkey didn’t work. Try again or use a code.'
          : 'That code isn’t right'
    throw createError({ status: 401, message, data: { code: failure } })
  }

  await clearRateLimit(limits[0]!.key)
  await startSession(event, user, { verified: true })
  await audit(
    event,
    'auth.signed_in',
    userTarget(user),
    { method: via === 'reset' ? 'password_reset' : 'password', secondFactor: method },
    { actor: personActor(user) },
  )
  if (method === 'recovery_code')
    notifyAccount(
      event,
      user,
      'recovery_code_used',
      `${recoveryCodesLeft} recovery code${recoveryCodesLeft === 1 ? ' is' : 's are'} left.`,
    )
  return { user: toPublicUser(user), recoveryCodesLeft }
})
