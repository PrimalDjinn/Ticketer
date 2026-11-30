/** Which AI features are on, for the team's pages. */
export default defineEventHandler(async (event): Promise<AiStatusDTO> => {
  await requireInternal(event)
  const config = await aiConfig(event)
  const on = config.enabled && !config.problem
  return { summaries: on && config.features.summaries, writing: on && config.features.writing, triage: on && config.features.triage }
})
