/** Starts setting up an authenticator app: a new secret for the QR code. Active once a code is confirmed. */
export default defineEventHandler(async (event) => {
  const user = await requireTwoFactorAccount(event)
  await requireRecentVerification(event)
  return startAuthenticatorSetup(event, user)
})
