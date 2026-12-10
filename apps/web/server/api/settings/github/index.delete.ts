import { db, schema } from 'hub:db'

/** Forgets the stored GitHub App (not the app on GitHub). Project links stay, but nothing syncs until an app is set up. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const current = await getSetting('github', githubSettingsShape)
  await deleteSetting('github')
  await db.delete(schema.githubInstallations)
  await audit(event, 'settings.github.removed', { type: 'settings', id: 'github', name: 'GitHub' }, { appId: current?.appId, slug: current?.slug })
  return { ok: true }
})
