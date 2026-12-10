<script setup lang="ts">
/**
 * OAuth consent: an assistant asks to act as you, an app asks to be installed, or the desktop and mobile app asks to
 * sign you in. See server/utils/oauth.ts.
 */
definePageMeta({ layout: 'auth', middleware: 'auth' })
useSeoMeta({ title: 'Allow access' })

interface AuthorizeInfo {
  client: { type: 'client' | 'app' | 'native'; name: string; homepage: string | null; icon: string | null; redirectHost: string }
  app: {
    description: string
    scopes: string[]
    webhook: { events: string[]; includeNotes: boolean; includeEmails: boolean } | null
    extensions: { type: string; key: string; label: string }[]
    bot: { name?: string; mentionable: boolean; assignable: boolean }
    installed: boolean
  } | null
  requested: string[]
  allScopes: string[]
  allowed: boolean
}

const route = useRoute()
const { data, error } = await useFetch<AuthorizeInfo>('/api/oauth/authorize', { query: route.query })
const isApp = computed(() => data.value?.client.type === 'app')
const isNative = computed(() => data.value?.client.type === 'native')

// Assistants: what was asked for, or reading the basics if nothing was. Internal notes and email addresses are opt-in.
const DEFAULT_SCOPES = ['tickets:read', 'conversations:read', 'projects:read', 'tasks:read']
const chosen = ref<string[]>([])
watch(
  data,
  (value) => {
    if (!value) return
    chosen.value = value.requested.length ? [...value.requested] : [...DEFAULT_SCOPES]
  },
  { immediate: true },
)
function toggle(scope: string, on: boolean) {
  chosen.value = on ? [...new Set([...chosen.value, scope])] : chosen.value.filter((s) => s !== scope)
}

const busy = ref<'approve' | 'deny' | null>(null)
const problem = ref<string | null>(null)
async function answer(approve: boolean) {
  busy.value = approve ? 'approve' : 'deny'
  problem.value = null
  try {
    const result = await $fetch<{ redirect: string }>('/api/oauth/authorize', { method: 'POST', body: { ...route.query, approve, scopes: chosen.value } })
    window.location.href = result.redirect
  } catch (e) {
    problem.value = errorMessage(e, 'Something went wrong')
    busy.value = null
  }
}
</script>

<template>
  <div class="w-full max-w-md space-y-6">
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="This request can't be used" :description="errorMessage(error)" />

    <template v-else-if="data">
      <div class="flex items-center gap-3">
        <img v-if="data.client.icon" :src="data.client.icon" alt="" class="size-10 rounded-lg" referrerpolicy="no-referrer" />
        <span v-else class="grid size-10 place-items-center rounded-lg bg-elevated"><UIcon :name="isApp ? 'i-lucide-blocks' : 'i-lucide-bot'" class="size-5 text-muted" /></span>
        <div class="min-w-0">
          <h1 class="truncate text-lg font-semibold text-highlighted">{{ isNative ? `Sign in to the ${data.client.name}?` : isApp ? `Install ${data.client.name}?` : `Connect ${data.client.name}?` }}</h1>
          <p class="text-sm text-muted">
            <template v-if="isNative">The app on your computer or phone gets the same access you have here.</template>
            <template v-else-if="isApp">It becomes an app on this Ticketer, with its own account.</template>
            <template v-else>It will act as you, with only what you allow here.</template>
          </p>
        </div>
      </div>

      <UAlert
        v-if="!data.allowed"
        color="warning"
        variant="subtle"
        icon="i-lucide-lock"
        :title="isNative ? 'This account can’t sign in to the app' : isApp ? 'Only admins can install apps' : 'Only people on the team can connect apps'"
      />

      <!-- The desktop and mobile app: everything you can do, like this browser -->
      <div v-else-if="isNative" class="space-y-2 text-sm text-muted">
        <p>Only allow this if you just chose <strong class="text-highlighted">Sign in</strong> in the app yourself.</p>
        <p>To end it, sign out in the app. People on the team can also revoke it under Account → Access tokens.</p>
      </div>

      <!-- An app: what it gets is set by its manifest -->
      <div v-else-if="isApp && data.app" class="space-y-4 text-sm">
        <p v-if="data.app.description" class="text-muted">{{ data.app.description }}</p>
        <div>
          <p class="font-medium text-highlighted">It will be able to</p>
          <ul class="mt-1 list-inside list-disc text-muted">
            <li v-for="s in data.app.scopes" :key="s">{{ scopeLabel(s) }}</li>
            <li v-if="!data.app.scopes.length">Nothing in Ticketer's data</li>
          </ul>
        </div>
        <div v-if="data.app.webhook">
          <p class="font-medium text-highlighted">It will be told about</p>
          <p class="text-muted">
            {{ data.app.webhook.events.includes('*') ? 'Every change' : data.app.webhook.events.join(', ') }}<template v-if="data.app.webhook.includeNotes">, including internal notes</template><template v-if="data.app.webhook.includeEmails">, with email addresses</template>
          </p>
        </div>
        <div v-if="data.app.extensions.length">
          <p class="font-medium text-highlighted">It adds</p>
          <ul class="mt-1 list-inside list-disc text-muted">
            <li v-for="x in data.app.extensions" :key="x.key">“{{ x.label }}” ({{ x.type.replace('.', ' ') }})</li>
          </ul>
        </div>
        <p v-if="data.app.installed" class="text-muted">It's installed already: allowing again connects it with a new sign-in.</p>
      </div>

      <!-- An assistant: choose what it may do -->
      <fieldset v-else class="space-y-1.5">
        <legend class="text-sm font-medium text-default">What may it do?</legend>
        <div class="divide-y divide-default rounded-md border border-default">
          <div v-for="g in SCOPE_GROUPS" :key="g.read" class="flex items-center gap-4 px-3 py-2 text-sm">
            <span class="flex-1">{{ g.label }}</span>
            <UCheckbox :model-value="chosen.includes(g.read)" label="Read" :aria-label="`${g.label}: read`" @update:model-value="(v) => toggle(g.read, !!v)" />
            <UCheckbox v-if="g.write" :model-value="chosen.includes(g.write)" label="Change" :aria-label="`${g.label}: change`" @update:model-value="(v) => toggle(g.write!, !!v)" />
            <span v-else class="w-[4.5rem]" />
          </div>
        </div>
        <p class="text-xs text-muted">It can never do more than you can. You can disconnect it any time under Account → Access tokens.</p>
      </fieldset>

      <UAlert v-if="problem" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="problem" />

      <div class="flex items-center justify-between gap-3">
        <p class="min-w-0 truncate text-xs text-dimmed">{{ isNative ? 'Returns to the app' : `Returns to ${data.client.redirectHost}` }}</p>
        <div class="flex gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" :loading="busy === 'deny'" @click="answer(false)" />
          <UButton
            :label="isNative ? 'Sign in' : isApp ? 'Install' : 'Allow'"
            :loading="busy === 'approve'"
            :disabled="!data.allowed || (!isApp && !isNative && !chosen.length)"
            @click="answer(true)"
          />
        </div>
      </div>
    </template>
  </div>
</template>
