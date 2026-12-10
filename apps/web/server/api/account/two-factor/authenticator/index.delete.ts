/** Removes the authenticator app. Without a passkey left, two-factor sign-in goes off (and the person is emailed). */
export default defineEventHandler(async (event) => {
  const user = await requireTwoFactorAccount(event)
  await requireRecentVerification(event)
  await assertMayRemoveLastFactor(user, 'authenticator')
  if (!(await removeAuthenticator(user.id))) return { removed: false, twoFactor: !!user.twoFactorAt }
  useLogger('two-factor').info('authenticator app removed', { userId: user.id })
  await audit(event, 'account.authenticator_removed', userTarget(user))
  const turnedOff = await turnOffIfNoneLeft(event, user)
  return { removed: true, twoFactor: !turnedOff && !!user.twoFactorAt }
})
