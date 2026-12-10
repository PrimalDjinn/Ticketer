export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const settings = await readValidatedBody(event, reminderSettingsShape.parse)
  const current = await getSetting('reminders', reminderSettingsShape)
  await setSetting('reminders', settings)
  const changes = auditChanges(current ?? reminderSettingsShape.parse({}), settings)
  if (changes.changed?.length) await audit(event, 'settings.reminders.updated', { type: 'settings', id: 'reminders', name: 'Due-date reminders' }, changes)
  useLogger('settings').info('reminder settings changed', settings)
  return settings
})
