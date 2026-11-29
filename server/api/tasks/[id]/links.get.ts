/** Links on a task. */
export default defineEventHandler(async (event) => {
  await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, taskParams.parse)
  await loadTask(id)
  return linksFor('task', id)
})
