/** Admins: allow or stop personal access tokens. Turning them off stops every token until they're on again. */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const input = await readValidatedBody(event, apiTokenSettingsShape.parse)
  const before = { enabled: await apiTokensEnabled() }
  await setSetting('apiTokens', input)
  const changes = auditChanges(before, input)
  if (changes.changed?.length) await audit(event, 'settings.api.updated', { type: 'settings', id: 'api', name: 'API' }, changes)
  useLogger('api').info('access tokens setting changed', { enabled: input.enabled, by: admin.id })
  return input
})
