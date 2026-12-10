/** Sends any reminders that are due now, without waiting for the scheduled hour. Each due date is still reminded once. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const result = await sendDueReminders(event, { force: true })
  await audit(event, 'settings.reminders.sent', { type: 'settings', id: 'reminders', name: 'Due-date reminders' }, { tasks: result.tasks, people: result.people, skipped: result.skipped })
  return result
})
