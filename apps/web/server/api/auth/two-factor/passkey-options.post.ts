import { z } from 'zod'

const body = z.object({ token: z.string().min(20).max(2000) })

/** Starts the second sign-in step with a passkey: the account's passkeys for this address. */
export default defineEventHandler(async (event) => {
  const { token } = await readValidatedBody(event, body.parse)
  await limitAttempts(event, [authLimit('passkeyOptions', clientAddressKey(event))])
  const { user } = await redeemChallenge(token)
  return passkeyAuthenticationOptions(event, 'second_factor', user.id)
})
