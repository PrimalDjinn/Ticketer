<script setup lang="ts">
/**
 * Where team members land when an admin requires two-factor sign-in and they haven't set it up (see
 * app/middleware/two-factor-setup.global.ts). Nothing else opens until they have.
 */
definePageMeta({ layout: false, middleware: 'auth' })
useSeoMeta({ title: 'Set up two-factor sign-in' })

const route = useRoute()
const { session, fetch: refreshSession, clear } = useUserSession()
const enabled = ref(false)
const redirect = computed(() => {
  const value = route.query.redirect
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/auth/')
    ? value
    : '/'
})

async function onChanged(security: SecurityDTO) {
  enabled.value = security.enabled
  await refreshSession()
}

async function signOut() {
  await $fetch('/api/auth/logout', { method: 'POST' })
  await clear()
  await navigateTo('/auth/login')
}
</script>

<template>
  <div class="relative isolate flex min-h-dvh justify-center overflow-hidden bg-muted px-4 py-12">
    <div class="hero-glow pointer-events-none absolute inset-x-0 top-0 -z-10 h-[28rem]" aria-hidden="true" />
    <div class="w-full max-w-2xl space-y-6">
      <div class="flex justify-center">
        <BrandMark size="lg" />
      </div>
      <div class="space-y-6 rounded-xl border border-default bg-default p-6 shadow-float sm:p-7">
        <div class="space-y-1">
          <h1 class="text-xl font-semibold text-highlighted">Set up two-factor sign-in</h1>
          <p v-if="!enabled" class="text-sm text-muted">
            Your team's admins require it. Set up an authenticator app or add a passkey; you can use Ticketer as soon as
            one is set up.
          </p>
        </div>
        <AccountSecurity @changed="onChanged" />
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-default pt-4">
          <UButton color="neutral" variant="ghost" icon="i-lucide-log-out" label="Sign out" @click="signOut" />
          <UButton
            v-if="enabled || !session?.twoFactorSetup"
            :to="redirect"
            trailing-icon="i-lucide-arrow-right"
            label="Continue"
          />
        </div>
      </div>
    </div>
  </div>
</template>
