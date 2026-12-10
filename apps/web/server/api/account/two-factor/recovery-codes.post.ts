/** New recovery codes; the old ones stop working. Shown this once. */
export default defineEventHandler(async (event) => {
  const user = await requireTwoFactorAccount(event)
  await requireRecentVerification(event)
  if (!user.twoFactorAt) throw createError({ status: 400, message: 'Turn on two-factor sign-in first' })
  const recoveryCodes = await replaceRecoveryCodes(user.id)
  await audit(event, 'account.recovery_codes_regenerated', userTarget(user))
  return { recoveryCodes }
})
