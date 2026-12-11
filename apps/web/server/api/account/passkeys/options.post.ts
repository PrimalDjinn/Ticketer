/** Starts adding a passkey to your account. */
export default defineEventHandler(async (event) => {
  const user = await requireTwoFactorAccount(event)
  await requireRecentVerification(event)
  return passkeyRegistrationOptions(event, user)
})
