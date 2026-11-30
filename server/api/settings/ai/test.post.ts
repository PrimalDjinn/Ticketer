/** Settings → AI → Test: one tiny request to each configured model. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const config = await aiConfig(event)
  if (config.problem) throw createError({ status: 400, message: config.problem })
  return { results: await testAi(event, config) }
})
