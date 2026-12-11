<script setup lang="ts">
import { z } from 'zod'

/** Settings > Who can sign up: invitation only, or anyone, as which role. See docs/admin/sign-up.md. */
definePageMeta({ middleware: ['auth', 'admin'] })
useSeoMeta({ title: 'Who can sign up · Settings' })

const toast = useToast()
const { data: settings } = await useFetch<{ signup: SignupMode; managed: boolean }>('/api/settings', { deep: true })
const options = [
  { value: 'invite', label: 'Invitation only', description: 'People join through an invitation link from People.' },
  {
    value: 'external',
    label: 'Anyone, as external',
    description: 'A customer portal: their own tickets, public issues and support chat.',
  },
  {
    value: 'viewer',
    label: 'Anyone, as viewer',
    description: 'Joins the team with read-only access to every project and ticket.',
  },
  {
    value: 'member',
    label: 'Anyone, as member',
    description: 'Joins the team and can edit projects, tasks and tickets.',
  },
] satisfies { value: SignupMode; label: string; description: string }[]
const schema = z.enum(SIGNUP_MODES)
const saving = ref(false)

async function set(value: unknown) {
  if (!settings.value) return
  const previous = settings.value.signup
  const signup = schema.parse(value)
  settings.value.signup = signup
  saving.value = true
  try {
    await $fetch('/api/settings', { method: 'PATCH', body: { signup } })
    toast.add({
      title:
        signup === 'invite' ? 'Sign-up is now by invitation only' : `Anyone can now sign up as ${rolePhrase(signup)}`,
      color: 'success',
    })
  } catch (e) {
    settings.value.signup = previous
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
const warning = computed(() => settings.value?.signup === 'member' || settings.value?.signup === 'viewer')
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-lg font-semibold text-highlighted">Who can sign up</h1>
      <p class="text-sm text-muted">
        Whether people need an invitation, or anyone who finds the sign-up page can make an account, and as what.
        Invitations and single sign-on work whatever you choose; see
        <ULink to="/settings/sign-in" class="text-primary">Sign-in</ULink>.
      </p>
    </div>
    <UAlert
      v-if="!settings"
      color="error"
      variant="subtle"
      icon="i-lucide-cloud-off"
      title="Couldn't load who can sign up"
      description="Check your connection, then reload the page."
    />
    <template v-else>
      <URadioGroup
        :model-value="settings.signup"
        :items="options"
        :disabled="saving"
        variant="table"
        legend="Who can sign up"
        @update:model-value="set"
      />
      <UAlert
        v-if="warning"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        title="Anyone who finds the sign-up page joins your team"
        :description="`New accounts become ${settings.signup === 'member' ? 'members who can edit projects, tasks and tickets' : 'viewers who can read every project and ticket'}. Choose “Anyone, as external” for a customer portal.`"
      />
      <p class="text-sm text-muted">
        To invite someone, go to <ULink to="/users?new=1" class="text-primary">People</ULink> and select
        <strong>Invite</strong>.
      </p>
    </template>
  </div>
</template>
