/** Changes the paging caps, guest paging or the heartbeat. The heartbeat address is checked like a webhook's. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const input = await readValidatedBody(event, pagingSettingsBody.parse)
  const changes = await savePagingSettings(input)
  if (changes.changed?.length)
    await audit(event, 'settings.paging.updated', { type: 'settings', id: 'paging', name: 'Paging' }, changes)
  return pagingSettingsDTO()
})
