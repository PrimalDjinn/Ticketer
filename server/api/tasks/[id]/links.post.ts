/** Adds a link to a task, or updates the one with the same URL. */
export default defineEventHandler(async (event) => {
  const user = await requireEditor(event)
  const { id } = await getValidatedRouterParams(event, taskParams.parse)
  await loadTask(id)
  const input = await readValidatedBody(event, linkBody.parse)
  const row = await upsertLink(event, 'task', id, input, user.id)
  return (await linksFor('task', id)).find((l) => l.id === row.id)
})
