/** Changes what pages me: tickets, monitors, quiet hours, on call, content level, browser and phone pushes. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const input = await readValidatedBody(event, pagingPrefsBody.parse)
  const prefs = await savePrefs(user.id, user.role as 'admin' | 'member' | 'viewer', input)
  return { prefs, isDefault: false }
})
