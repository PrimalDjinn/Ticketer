/**
 * An admin requires two-factor sign-in and this team member hasn't set it up: every page but the setup (and the
 * sign-in pages) sends them there. The server refuses their API calls meanwhile (server/middleware/1.session.ts).
 */
export default defineNuxtRouteMiddleware((to) => {
  const { session, loggedIn } = useUserSession()
  if (!loggedIn.value || !session.value?.twoFactorSetup) return
  if (to.path === '/auth/two-factor-setup' || to.path.startsWith('/auth/')) return
  return navigateTo({
    path: '/auth/two-factor-setup',
    query: to.fullPath !== '/' ? { redirect: to.fullPath } : undefined,
  })
})
