/** Cancels a pending email change (the link stops working). */
export default defineEventHandler(async (event) => {
  const user = await requireMember(event)
  await cancelEmailChange(user.id)
  return { ok: true }
})
