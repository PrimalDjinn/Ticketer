export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const settings = await readValidatedBody(event, pushSettingsShape.parse)
  const current = await pushSettings()
  await setSetting('push', settings)
  const changes = auditChanges(current, settings)
  if (changes.changed?.length)
    await audit(event, 'settings.push.updated', { type: 'settings', id: 'push', name: 'Push notifications' }, changes)
  useLogger('settings').info('push settings changed', settings)
  return settings
})
