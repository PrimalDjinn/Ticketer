import { z } from 'zod'

/** Uninstalls: tokens and webhook stop at once; what the app did stays in history under its name. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, z.object({ id: z.string().max(40) }).parse)
  const app = await loadApp(id)
  await uninstallApp(app)
  await audit(event, 'app.uninstalled', { type: 'app', id: app.id, name: app.name }, { kind: app.kind })
  return { ok: true }
})
