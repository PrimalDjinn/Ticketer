import { z } from 'zod'

const body = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{3} ?\d{3}$/, 'Enter the 6-digit code from the app'),
})

/**
 * Confirms the app with a code from it. The first second factor turns two-factor sign-in on and returns recovery
 * codes, shown this once.
 */
export default defineEventHandler(async (event) => {
  const user = await requireTwoFactorAccount(event)
  const { code } = await readValidatedBody(event, body.parse)
  const limits = [authLimit('twoFactorAccount', user.id)]
  await refuseWhileLimited(event, limits)
  if (!(await confirmAuthenticatorSetup(user, code))) {
    await countFailure(event, limits)
    throw createError({
      status: 400,
      message: 'That code isn’t right. Check the time on your phone and try the next one.',
    })
  }
  await clearRateLimit(limits[0]!.key)
  useLogger('two-factor').info('authenticator app added', { userId: user.id })
  await audit(event, 'account.authenticator_added', userTarget(user))
  const recoveryCodes = await turnOnTwoFactor(event, user, 'authenticator')
  return { recoveryCodes }
})
