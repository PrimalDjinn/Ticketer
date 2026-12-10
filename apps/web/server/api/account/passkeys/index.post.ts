import { z } from 'zod'

const body = z.object({
  name: z.string().trim().min(1, 'Name the passkey').max(60),
  response: registrationResponseShape,
})

/**
 * Adds a passkey (the browser's answer to POST /api/account/passkeys/options). The first second factor turns two-factor
 * sign-in on and returns recovery codes. The person is emailed either way.
 */
export default defineEventHandler(async (event) => {
  const user = await requireTwoFactorAccount(event)
  const { name, response } = await readValidatedBody(event, body.parse)
  const passkey = await registerPasskey(event, user, response, name)
  const synced = passkey.backedUp || passkey.deviceType === 'multiDevice'
  useLogger('two-factor').info('passkey added', { userId: user.id })
  await audit(event, 'account.passkey_added', userTarget(user), { name, synced })
  notifyAccount(event, user, 'passkey_added', name)
  const recoveryCodes = await turnOnTwoFactor(event, user, 'passkey')
  return {
    passkey: {
      id: passkey.id,
      name: passkey.name,
      synced,
      createdAt: passkey.createdAt,
      lastUsedAt: null,
    } satisfies PasskeyDTO,
    recoveryCodes,
  }
})
