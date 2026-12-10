/** Starts "Sign in with a passkey": the browser offers the passkeys it holds for this site. */
export default defineEventHandler(async (event) => {
  await limitAttempts(event, [authLimit('passkeyOptions', clientAddressKey(event))])
  return passkeyAuthenticationOptions(event, 'sign_in', null)
})
