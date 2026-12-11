/**
 * Workspace settings at a glance (admins): who can sign up, and whether a hosting service runs this workspace (then
 * Settings > Plan exists). Cheap on purpose: the sidebar and command palette ask for it on every page.
 */
export default defineEventHandler(async (event): Promise<{ signup: SignupMode; managed: boolean }> => {
  await requireAdmin(event)
  return { signup: await getSignupMode(), managed: isManaged(event) }
})
