/** Agent sessions on a task, newest first. Team only. */
export default defineEventHandler(async (event) => {
  await requireInternal(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  await loadTask(id)
  return sessionsFor({ type: 'task', id })
})
