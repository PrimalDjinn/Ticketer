/** Who linked which channel for their pages: provider and display name, never chat ids or topic tokens. Admins. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  return linkedAccounts()
})
