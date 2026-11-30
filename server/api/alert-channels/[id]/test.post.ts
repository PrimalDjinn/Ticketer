/** Sends a test alert through the channel. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  await testChannel(event, id)
  return { ok: true }
})
