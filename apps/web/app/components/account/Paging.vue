<script setup lang="ts">
/**
 * Account > Paging (the team): your own channels for pages (Telegram, ntfy, browser and phone push), what pages you,
 * quiet hours, on call and how much a page says. See docs/use/paging.md.
 */
interface UserChannel {
  id: number
  provider: 'telegram' | 'ntfy'
  displayName: string
  severities: PagingChannelLevel
  enabled: boolean
  state: 'pending' | 'connected' | 'disconnected'
  lastSentAt: string | null
  lastError: string | null
}
interface PagingAccount {
  prefs: PagingPrefs
  isDefault: boolean
  role: 'admin' | 'member' | 'viewer'
  canAct: boolean
  channels: UserChannel[]
  browsers: number
  phones: number
  telegram: { available: boolean; bot: string | null }
  ntfyServer: string | null
  personalStandard: boolean
}

const toast = useToast()
const { data, refresh } = await useFetch<PagingAccount>('/api/me/paging', { deep: true })
const draft = ref<PagingPrefs | null>(null)
watch(
  () => data.value?.prefs,
  (p) => {
    if (p) draft.value = { ...p, timeZone: p.timeZone ?? browserZone() }
  },
  { immediate: true },
)
function browserZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return 'UTC'
  }
}
const quietOn = ref(false)
watch(
  () => data.value?.prefs,
  (p) => (quietOn.value = !!p?.quietStart),
  { immediate: true },
)

/** Text fields for the nullable quiet-hours values. */
const text = (key: 'quietStart' | 'quietEnd' | 'timeZone') =>
  computed({
    get: () => draft.value?.[key] ?? '',
    set: (v: string) => {
      if (draft.value) draft.value[key] = v || null
    },
  })
const quietStart = text('quietStart')
const quietEnd = text('quietEnd')
const timeZone = text('timeZone')

const options = <K extends string>(meta: Record<K, { label: string }>) =>
  (Object.keys(meta) as K[]).map((value) => ({ value, label: meta[value].label }))

// --- preferences --------------------------------------------------------------------------------------------------
const saving = ref(false)
async function save() {
  if (!draft.value) return
  saving.value = true
  try {
    const body = {
      ...draft.value,
      quietStart: quietOn.value ? draft.value.quietStart || '22:00' : null,
      quietEnd: quietOn.value ? draft.value.quietEnd || '07:00' : null,
    }
    await $fetch('/api/me/paging', { method: 'PATCH', body })
    await refresh()
    toast.add({ title: 'Paging preferences saved', color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

// --- channels -----------------------------------------------------------------------------------------------------
const telegramLink = ref<{ link: string; bot: string; expiresAt: string } | null>(null)
const linking = ref(false)
async function connectTelegram() {
  linking.value = true
  try {
    telegramLink.value = await $fetch('/api/me/channels/telegram', { method: 'POST' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    linking.value = false
  }
}
onRealtime('paging.channels', async () => {
  const before = data.value?.channels.filter((c) => c.provider === 'telegram' && c.state === 'connected').length ?? 0
  await refresh()
  const after = data.value?.channels.filter((c) => c.provider === 'telegram' && c.state === 'connected').length ?? 0
  if (telegramLink.value && after > before) {
    telegramLink.value = null
    toast.add({ title: 'Telegram connected', description: 'Send a test to check it.', color: 'success' })
  }
})

const ntfyOpen = ref(false)
const ntfy = reactive({ url: '', token: '', severities: 'urgent' as PagingChannelLevel })
const addingNtfy = ref(false)
async function addNtfy() {
  addingNtfy.value = true
  try {
    await $fetch('/api/me/channels/ntfy', {
      method: 'POST',
      body: { url: ntfy.url.trim(), token: ntfy.token.trim() || null, severities: ntfy.severities },
    })
    ntfyOpen.value = false
    Object.assign(ntfy, { url: '', token: '', severities: 'urgent' })
    await refresh()
    toast.add({
      title: 'Code sent to the topic',
      description: 'Enter the six digits from your ntfy app to confirm it.',
      color: 'success',
    })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    addingNtfy.value = false
  }
}
const codes = reactive<Record<number, string>>({})
async function confirm(c: UserChannel) {
  try {
    await $fetch(`/api/me/channels/${c.id}/confirm`, { method: 'POST', body: { code: (codes[c.id] ?? '').trim() } })
    await refresh()
    toast.add({ title: 'Topic confirmed', color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
async function resend(c: UserChannel) {
  try {
    await $fetch(`/api/me/channels/${c.id}/resend`, { method: 'POST' })
    toast.add({ title: 'New code sent', color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
async function update(c: UserChannel, body: Partial<Pick<UserChannel, 'severities' | 'enabled'>>) {
  try {
    await $fetch(`/api/me/channels/${c.id}`, { method: 'PATCH', body })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
async function remove(c: UserChannel) {
  try {
    await $fetch(`/api/me/channels/${c.id}`, { method: 'DELETE' })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
const testing = ref<string | null>(null)
async function test(target: { channelId: number } | { push: 'webpush' | 'app' }, key: string) {
  testing.value = key
  try {
    await $fetch('/api/me/paging/test', { method: 'POST', body: target })
    toast.add({ title: 'Test page sent', color: 'success' })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    testing.value = null
  }
}
const STATE = {
  connected: { label: 'Connected', color: 'success' },
  pending: { label: 'Waiting for its code', color: 'warning' },
  disconnected: { label: 'Disconnected', color: 'error' },
} as const
</script>

<template>
  <section v-if="data && draft" id="paging" class="space-y-4">
    <div>
      <h2 class="font-semibold text-highlighted">Paging</h2>
      <p class="mt-1 text-sm text-muted">
        Get paged outside Ticketer for urgent tickets and outages, with a button to acknowledge. A page repeats until
        someone acknowledges it.
        <template v-if="data.isDefault"
          >You’re on the defaults for
          {{ data.role === 'admin' ? 'admins' : data.role === 'member' ? 'members' : 'viewers' }}.</template
        >
      </p>
      <p v-if="!data.canAct" class="mt-1 text-xs text-muted">
        As a viewer you get pages, but can’t acknowledge or resolve them.
      </p>
    </div>

    <div class="divide-y divide-default rounded-lg border border-default">
      <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <p class="text-sm font-medium text-highlighted">Your channels</p>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="data.telegram.available"
            size="sm"
            icon="i-simple-icons-telegram"
            label="Connect Telegram"
            color="neutral"
            variant="outline"
            :loading="linking"
            @click="connectTelegram"
          />
          <UButton
            size="sm"
            icon="i-lucide-bell-plus"
            label="Add ntfy topic"
            color="neutral"
            variant="outline"
            @click="ntfyOpen = true"
          />
        </div>
      </div>
      <div v-if="telegramLink" class="space-y-2 bg-elevated/50 px-4 py-3 text-sm">
        <p>
          Open the link in Telegram and press <strong>Start</strong>. It works once, for 10 minutes, and this page
          updates when it’s done.
        </p>
        <div class="flex flex-wrap gap-2">
          <UButton
            :to="telegramLink.link"
            target="_blank"
            external
            icon="i-lucide-external-link"
            :label="`Open @${telegramLink.bot}`"
            size="sm"
          />
          <UButton label="Cancel" size="sm" color="neutral" variant="ghost" @click="telegramLink = null" />
        </div>
      </div>
      <p v-if="!data.telegram.available" class="px-4 py-2 text-xs text-muted">
        Telegram isn’t available: an admin sets up the bot under Monitoring > Paging.
      </p>

      <div v-for="c in data.channels" :key="c.id" class="space-y-2 px-4 py-3">
        <div class="flex flex-wrap items-center gap-3">
          <UIcon
            :name="c.provider === 'telegram' ? 'i-simple-icons-telegram' : 'i-lucide-bell-ring'"
            class="size-4 text-muted"
          />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-highlighted">
              {{ c.provider === 'telegram' ? 'Telegram' : 'ntfy' }} · {{ c.displayName }}
            </p>
            <p class="text-xs text-muted">
              <UBadge :color="STATE[c.state].color" variant="subtle" size="sm" :label="STATE[c.state].label" />
              <span v-if="c.lastError" class="ml-1 text-error">{{ c.lastError }}</span>
              <span v-else-if="c.lastSentAt" class="ml-1"
                >Last page <NuxtTime :datetime="c.lastSentAt" relative
              /></span>
            </p>
          </div>
          <USelect
            :model-value="c.severities"
            :items="options(pagingChannelLevelMeta)"
            size="sm"
            class="w-44"
            :aria-label="`${c.displayName} takes`"
            @update:model-value="(v) => update(c, { severities: v as PagingChannelLevel })"
          />
          <UButton
            v-if="c.state === 'connected'"
            size="sm"
            color="neutral"
            variant="outline"
            label="Test"
            :loading="testing === `c${c.id}`"
            @click="test({ channelId: c.id }, `c${c.id}`)"
          />
          <USwitch
            :model-value="c.enabled"
            :aria-label="`${c.displayName} on`"
            @update:model-value="(v: boolean) => update(c, { enabled: v })"
          />
          <UButton
            size="sm"
            color="error"
            variant="ghost"
            icon="i-lucide-trash-2"
            :aria-label="`Remove ${c.displayName}`"
            @click="remove(c)"
          />
        </div>
        <form v-if="c.state === 'pending'" class="flex flex-wrap items-center gap-2 pl-7" @submit.prevent="confirm(c)">
          <UInput
            v-model="codes[c.id]"
            inputmode="numeric"
            autocomplete="one-time-code"
            placeholder="123456"
            maxlength="6"
            size="sm"
            class="w-28"
            aria-label="Code from the topic"
          />
          <UButton type="submit" size="sm" label="Confirm" />
          <UButton size="sm" color="neutral" variant="ghost" label="Send a new code" @click="resend(c)" />
        </form>
        <p v-if="c.state === 'disconnected' && c.provider === 'telegram'" class="pl-7 text-xs text-muted">
          Select <strong>Connect Telegram</strong> to connect it again.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-3 px-4 py-3">
        <UIcon name="i-lucide-monitor" class="size-4 text-muted" />
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium text-highlighted">Browser push</p>
          <p class="text-xs text-muted">
            {{
              data.browsers
                ? `On for ${data.browsers} ${data.browsers === 1 ? 'browser' : 'browsers'}. A Critical page stays on screen until you act on it.`
                : 'Turn on push notifications on this device under Notifications first.'
            }}
          </p>
        </div>
        <USelect
          v-model="draft.browserPush"
          :items="options(pagingPushLevelMeta)"
          size="sm"
          class="w-44"
          aria-label="Browser push takes"
        />
        <UButton
          v-if="data.browsers"
          size="sm"
          color="neutral"
          variant="outline"
          label="Test"
          :loading="testing === 'webpush'"
          @click="test({ push: 'webpush' }, 'webpush')"
        />
      </div>
      <div class="flex flex-wrap items-center gap-3 px-4 py-3">
        <UIcon name="i-lucide-smartphone" class="size-4 text-muted" />
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium text-highlighted">Phone app</p>
          <p class="text-xs text-muted">
            {{
              data.phones
                ? `${data.phones} ${data.phones === 1 ? 'phone' : 'phones'} signed in to the app.`
                : 'Sign in to the Ticketer app on your phone to get pages there.'
            }}
          </p>
        </div>
        <USelect
          v-model="draft.appPush"
          :items="options(pagingPushLevelMeta)"
          size="sm"
          class="w-44"
          aria-label="Phone app takes"
        />
        <UButton
          v-if="data.phones"
          size="sm"
          color="neutral"
          variant="outline"
          label="Test"
          :loading="testing === 'app'"
          @click="test({ push: 'app' }, 'app')"
        />
      </div>
    </div>

    <div class="space-y-4 rounded-lg border border-default p-4">
      <p class="text-sm font-medium text-highlighted">What pages me</p>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField label="Tickets"
          ><USelect v-model="draft.tickets" :items="options(pagingTicketLevelMeta)" class="w-full"
        /></UFormField>
        <UFormField label="Which tickets"
          ><USelect
            v-model="draft.ticketScope"
            :items="options(pagingTicketScopeMeta)"
            class="w-full"
            :disabled="draft.tickets === 'off'"
        /></UFormField>
        <UFormField label="Monitors" help="Follow a monitor on Monitoring."
          ><USelect v-model="draft.monitors" :items="options(pagingMonitorLevelMeta)" class="w-full"
        /></UFormField>
        <UFormField
          label="Content"
          :help="
            data.personalStandard
              ? 'Standard adds the title, the reporter’s name and 300 characters of the description.'
              : 'An admin keeps pages to Minimal on this site.'
          "
        >
          <USelect
            v-model="draft.contentLevel"
            :items="[
              { value: 'minimal', label: 'Minimal: severity, reference, link' },
              { value: 'standard', label: 'Standard: also title and excerpt' },
            ]"
            class="w-full"
            :disabled="!data.personalStandard"
          />
        </UFormField>
      </div>
      <USwitch v-model="quietOn" label="Quiet hours" description="Urgent pages wait until they end." />
      <div v-if="quietOn" class="grid gap-4 pl-1 sm:grid-cols-3">
        <UFormField label="From"><UInput v-model="quietStart" type="time" class="w-full" /></UFormField>
        <UFormField label="To"><UInput v-model="quietEnd" type="time" class="w-full" /></UFormField>
        <UFormField label="Time zone"
          ><UInput v-model="timeZone" placeholder="Africa/Nairobi" class="w-full"
        /></UFormField>
        <UCheckbox
          v-model="draft.quietCritical"
          label="Still send Critical"
          description="Critical pages wake you anyway."
          class="sm:col-span-3"
        />
      </div>
      <USwitch
        v-model="draft.onCall"
        label="On call"
        description="You get every page first, whatever the settings above say. The team can see who’s on call in each page’s timeline."
      />
      <UButton label="Save" :loading="saving" @click="save" />
    </div>

    <UModal
      v-model:open="ntfyOpen"
      title="Add an ntfy topic"
      description="Pages arrive in the ntfy app, with Acknowledge and Resolve buttons."
    >
      <template #body>
        <form id="ntfy-form" class="space-y-4" @submit.prevent="addNtfy">
          <UFormField
            label="Topic URL"
            required
            :help="
              data.ntfyServer
                ? `Topics must be on ${data.ntfyServer}.`
                : 'Pick a hard-to-guess topic name: anyone who knows it can read it, unless it needs a token.'
            "
          >
            <UInput
              v-model="ntfy.url"
              type="url"
              placeholder="https://ntfy.sh/jane-pages-x7k2"
              required
              class="w-full"
            />
          </UFormField>
          <UFormField label="Access token" hint="For protected topics"
            ><UInput v-model="ntfy.token" type="password" autocomplete="off" class="w-full"
          /></UFormField>
          <UFormField label="Takes"
            ><USelect v-model="ntfy.severities" :items="options(pagingChannelLevelMeta)" class="w-full"
          /></UFormField>
          <p class="text-xs text-muted">
            Ticketer sends a six-digit code to the topic. Enter it here to confirm the topic is yours.
          </p>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="ntfyOpen = false" />
          <UButton
            type="submit"
            form="ntfy-form"
            label="Send code"
            :loading="addingNtfy"
            :disabled="!ntfy.url.trim()"
          />
        </div>
      </template>
    </UModal>
  </section>
</template>
