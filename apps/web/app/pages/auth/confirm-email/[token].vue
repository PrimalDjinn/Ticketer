<script setup lang="ts">
/** The link sent to a new email address. A button (not the page load) confirms, so mail scanners can't. */
definePageMeta({ layout: 'auth' })
useSeoMeta({ title: 'Confirm your email address' })

const route = useRoute()
const { loggedIn, fetch: refreshSession } = useUserSession()
const loading = ref(false)
const error = ref('')
const done = ref<string | null>(null)

async function confirm() {
  loading.value = true
  error.value = ''
  try {
    const { email } = await $fetch<{ email: string }>('/api/auth/confirm-email', { method: 'POST', body: { token: String(route.params.token) } })
    done.value = email
    if (loggedIn.value) await refreshSession()
  } catch (e) {
    error.value = errorMessage(e, 'Could not confirm the address')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <div class="space-y-1 text-center">
      <h1 class="text-xl font-semibold text-highlighted">{{ done ? 'Email address changed' : 'Confirm your new email address' }}</h1>
      <p class="text-sm text-muted">
        <template v-if="done">Your account now uses {{ done }}. Use it to sign in from now on.</template>
        <template v-else>Your account switches to this address when you confirm.</template>
      </p>
    </div>
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="error" />
    <UButton v-if="done" block :to="loggedIn ? '/account' : '/auth/login'" :label="loggedIn ? 'Back to your account' : 'Sign in'" />
    <UButton v-else block :loading="loading" label="Confirm email address" @click="confirm" />
  </div>
</template>
