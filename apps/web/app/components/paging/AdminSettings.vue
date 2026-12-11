<script setup lang="ts">
/**
 * Settings > Paging settings, for admins: the Telegram bot people link to, reminders and escalation, rules for personal
 * channels, and who linked what. See docs/admin/paging.md.
 */
interface Settings extends PageTiming {
  personalStandard: boolean
  linksWithoutSignIn: boolean
  ntfyServer: string | null
  telegram: {
    connected: boolean
    username: string | null
    webhookHost: string | null
    connectedAt: number | null
    tokenFromEnv: boolean
    problem: string | null
  }
}
interface Linked {
  id: number
  provider: 'telegram' | 'ntfy'
  displayName: string
  state: 'pending' | 'connected' | 'disconnected'
  user: { id: string; name: string }
}
const toast = useToast()
const { data: settings, refresh } = await useFetch<Settings>('/api/settings/paging')
const { data: links, refresh: refreshLinks } = await useFetch<Linked[]>('/api/settings/paging/links', {
  default: () => [],
})

const timing = ref<PageTiming>({ ...DEFAULT_PAGE_TIMING })
const personal = ref({ personalStandard: true, linksWithoutSignIn: true, ntfyServer: '' })
watch(
  settings,
  (s) => {
    if (!s) return
    timing.value = {
      remindCriticalMinutes: s.remindCriticalMinutes,
      remindUrgentMinutes: s.remindUrgentMinutes,
      escalation: s.escalation,
      escalateMinutes: s.escalateMinutes,
    }
    personal.value = {
      personalStandard: s.personalStandard,
      linksWithoutSignIn: s.linksWithoutSignIn,
      ntfyServer: s.ntfyServer ?? '',
    }
  },
  { immediate: true },
)
const saving = ref(false)
async function save(body: Record<string, unknown>) {
  saving.value = true
  try {
    await $fetch('/api/settings/paging', { method: 'PATCH', body })
    await refresh()
    toast.add({ title: 'Paging settings saved', color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
const saveTiming = () => save({ ...timing.value })
const savePersonal = () => save({ ...personal.value, ntfyServer: personal.value.ntfyServer.trim() || null })

const botToken = ref('')
const connecting = ref(false)
async function connect() {
  connecting.value = true
  try {
    await $fetch('/api/settings/paging/telegram', { method: 'POST', body: { botToken: botToken.value.trim() || null } })
    botToken.value = ''
    await refresh()
    toast.add({
      title: 'Telegram bot connected',
      description: 'People can connect it under Account > Paging.',
      color: 'success',
    })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    connecting.value = false
  }
}
const confirmRemove = ref(false)
async function removeBot() {
  try {
    await $fetch('/api/settings/paging/telegram', { method: 'DELETE' })
    confirmRemove.value = false
    await Promise.all([refresh(), refreshLinks()])
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
async function unlink(l: Linked) {
  try {
    await $fetch(`/api/settings/paging/links/${l.id}`, { method: 'DELETE' })
    await refreshLinks()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
</script>

<template>
  <template v-if="settings">
    <section class="space-y-4 rounded-lg border border-default p-4">
      <div>
        <h2 class="font-medium text-highlighted">Telegram bot for personal pages</h2>
        <p class="text-sm text-muted">
          Create a bot with @BotFather in Telegram and paste its token. Tenzi registers a webhook for it, so people
          can connect their own Telegram under Account > Paging and acknowledge pages with a button. Telegram needs this
          site at a public https:// address.
        </p>
      </div>
      <UAlert
        v-if="settings.telegram.problem"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="settings.telegram.problem"
      />
      <p v-if="settings.telegram.connected" class="text-sm">
        Connected as <strong>@{{ settings.telegram.username }}</strong
        >, receiving updates at {{ settings.telegram.webhookHost }}.
        <span v-if="settings.telegram.tokenFromEnv" class="text-muted"
          >The token comes from NUXT_TELEGRAM_BOT_TOKEN.</span
        >
      </p>
      <div class="flex flex-wrap items-end gap-2">
        <UFormField
          :label="settings.telegram.connected ? 'New bot token' : 'Bot token'"
          :hint="settings.telegram.tokenFromEnv ? 'Optional: NUXT_TELEGRAM_BOT_TOKEN is set' : undefined"
          class="min-w-64 flex-1"
        >
          <UInput v-model="botToken" type="password" autocomplete="off" placeholder="123456789:AA…" class="w-full" />
        </UFormField>
        <UButton
          :label="settings.telegram.connected ? 'Reconnect' : 'Connect'"
          :loading="connecting"
          :disabled="!botToken.trim() && !settings.telegram.tokenFromEnv"
          @click="connect"
        />
        <UButton
          v-if="settings.telegram.connected"
          label="Remove"
          color="error"
          variant="ghost"
          @click="confirmRemove = true"
        />
      </div>
      <p class="text-xs text-muted">
        Reconnecting gives the webhook a new secret. Connecting a different bot unlinks everyone’s Telegram: they
        connect the new bot themselves.
      </p>
    </section>

    <section class="space-y-4 rounded-lg border border-default p-4">
      <div>
        <h2 class="font-medium text-highlighted">Reminders and escalation</h2>
        <p class="text-sm text-muted">
          A page repeats to the people it reached until someone acknowledges it. If nobody does in time, it goes to
          every admin, on every channel they have.
        </p>
      </div>
      <div class="grid gap-4 sm:grid-cols-3">
        <UFormField label="Remind Critical every (min)" help="0: no reminders"
          ><UInputNumber v-model="timing.remindCriticalMinutes" :min="0" :max="120" class="w-full"
        /></UFormField>
        <UFormField label="Remind Urgent every (min)" help="0: no reminders"
          ><UInputNumber v-model="timing.remindUrgentMinutes" :min="0" :max="240" class="w-full"
        /></UFormField>
        <UFormField label="Escalate after (min)"
          ><UInputNumber
            v-model="timing.escalateMinutes"
            :min="1"
            :max="240"
            :disabled="!timing.escalation"
            class="w-full"
        /></UFormField>
      </div>
      <UCheckbox
        v-model="timing.escalation"
        label="Escalate unacknowledged pages to every admin"
        description="Critical escalations go through quiet hours; Urgent ones wait for them to end."
      />
      <UButton label="Save" :loading="saving" @click="saveTiming" />
    </section>

    <section class="space-y-4 rounded-lg border border-default p-4">
      <div>
        <h2 class="font-medium text-highlighted">Personal channels</h2>
        <p class="text-sm text-muted">
          Pages to people’s own channels say as little as possible: the severity, the ticket reference and a link
          (Minimal).
        </p>
      </div>
      <UCheckbox
        v-model="personal.personalStandard"
        label="People may choose Standard content"
        description="Adds the title, the reporter’s name and the first 300 characters of the description. Telegram and ntfy keep what they receive, and customer text can contain anything."
      />
      <UCheckbox
        v-model="personal.linksWithoutSignIn"
        label="Acknowledge from links without signing in"
        description="Lets the buttons in ntfy and push notifications work from a lock screen. Each link works once, for 24 hours, and only for the page and person it was sent to."
      />
      <UFormField
        label="Only ntfy topics on"
        hint="Optional"
        help="For example your own ntfy server. Empty: any server."
      >
        <UInput
          v-model="personal.ntfyServer"
          type="url"
          placeholder="https://ntfy.example.com"
          class="w-full sm:w-96"
        />
      </UFormField>
      <UButton label="Save" :loading="saving" @click="savePersonal" />
    </section>

    <section class="space-y-3 rounded-lg border border-default p-4">
      <h2 class="font-medium text-highlighted">Linked accounts</h2>
      <p v-if="!links.length" class="text-sm text-muted">Nobody has connected Telegram or ntfy yet.</p>
      <div v-for="l in links" :key="l.id" class="flex flex-wrap items-center gap-3 text-sm">
        <UIcon
          :name="l.provider === 'telegram' ? 'i-simple-icons-telegram' : 'i-lucide-bell-ring'"
          class="size-4 text-muted"
        />
        <span class="min-w-0 flex-1 truncate">
          <strong>{{ l.user.name }}</strong> · {{ l.provider === 'telegram' ? 'Telegram' : 'ntfy' }} {{ l.displayName }}
          <span v-if="l.state !== 'connected'" class="text-muted"
            >({{ l.state === 'pending' ? 'not confirmed' : 'disconnected' }})</span
          >
        </span>
        <UButton size="xs" color="error" variant="ghost" label="Unlink" @click="unlink(l)" />
      </div>
    </section>

    <UModal
      v-model:open="confirmRemove"
      title="Remove the Telegram bot?"
      description="Its webhook is removed and everyone’s Telegram is unlinked. Pages keep going to their other channels."
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="confirmRemove = false" />
          <UButton label="Remove" color="error" @click="removeBot" />
        </div>
      </template>
    </UModal>
  </template>
</template>
