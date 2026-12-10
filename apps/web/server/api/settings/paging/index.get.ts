/** Paging settings for Monitoring > Paging (admins): caps for customers' urgent tickets and the heartbeat. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  return pagingSettingsDTO()
})
