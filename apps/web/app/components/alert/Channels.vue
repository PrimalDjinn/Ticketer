<script setup lang="ts">
/**
 * Alert channels: where alerts go when a monitor goes down or comes back, and urgent tickets if a channel takes them.
 * `editable` (Settings > Alert channels, admins): add, test, switch on and off, choose tickets, delete. Otherwise
 * read-only (Paging, for the team). See docs/admin/monitoring.md#alert-channels.
 */
const props = defineProps<{ editable?: boolean }>()

const toast = useToast()
const { data: channels, refresh } = await useFetch<AlertChannelDTO[]>('/api/alert-channels', {
  key: 'alert-channels',
  default: () => [],
})

const typeItems = Object.entries(alertChannelTypes).map(([value, t]) => ({ value, label: t.label, icon: t.icon }))
const ticketRuleItems = CHANNEL_TICKET_RULES.map((value) => ({ value, label: channelTicketRuleMeta[value].label }))
const contentLevelItems = CHANNEL_CONTENT_LEVELS.map((value) => ({
  value,
  label: channelContentLevelMeta[value].label,
  description: channelContentLevelMeta[value].description,
}))

// --- adding ----------------------------------------------------------------------------------------------------------
const addOpen = ref(false)
const draft = ref<{
  name: string
  type: AlertChannelType
  values: Record<string, string>
  tickets: ChannelTicketRule
  contentLevel: ChannelContentLevel
}>({
  name: '',
  type: 'slack',
  values: {},
  tickets: 'off',
  contentLevel: 'minimal',
})
const saving = ref(false)
const shownSecret = ref<string | null>(null)
function openAdd() {
  draft.value = { name: '', type: 'slack', values: {}, tickets: 'off', contentLevel: 'minimal' }
  addOpen.value = true
}
function config() {
  const d = draft.value
  const result: Record<string, unknown> = { type: d.type }
  for (const f of alertChannelTypes[d.type].fields) {
    const raw = (d.values[f.key] ?? '').trim()
    if (!raw && f.optional) continue
    if (f.list)
      result[f.key] = raw
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
    else if (d.type === 'http' && f.key === 'headers')
      result.headers = Object.fromEntries(
        raw
          .split('\n')
          .filter((l) => l.includes(':'))
          .map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]),
      )
    else if (d.type === 'http' && f.key === 'method') result.method = (raw || 'POST').toUpperCase()
    else result[f.key] = raw
  }
  return result
}
async function save() {
  saving.value = true
  try {
    const result = await $fetch<{ channel: AlertChannelDTO; secret: string | null }>('/api/alert-channels', {
      method: 'POST',
      body: {
        name: draft.value.name,
        tickets: draft.value.tickets,
        contentLevel: draft.value.contentLevel,
        config: config(),
      },
    })
    addOpen.value = false
    shownSecret.value = result.secret
    await refresh()
    toast.add({ title: `${result.channel.name} added. Send a test to check it.`, color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

// --- changing --------------------------------------------------------------------------------------------------------
const testing = ref<number | null>(null)
async function test(c: AlertChannelDTO, kind: 'monitor' | 'ticket') {
  testing.value = c.id
  try {
    await $fetch(`/api/alert-channels/${c.id}/test`, { method: 'POST', body: { kind } })
    toast.add({
      title: kind === 'ticket' ? `Test ticket page sent to ${c.name}` : `Test alert sent to ${c.name}`,
      color: 'success',
    })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    testing.value = null
    await refresh()
  }
}
const testItems = (c: AlertChannelDTO) => [
  { label: 'Monitor alert', icon: 'i-lucide-activity', onSelect: () => test(c, 'monitor') },
  { label: 'Urgent ticket page', icon: 'i-lucide-siren', onSelect: () => test(c, 'ticket') },
]
async function update(
  c: AlertChannelDTO,
  body: { enabled?: boolean; tickets?: ChannelTicketRule; contentLevel?: ChannelContentLevel },
) {
  await $fetch(`/api/alert-channels/${c.id}`, { method: 'PATCH', body }).catch((e) =>
    toast.add({ title: errorMessage(e), color: 'error' }),
  )
  await refresh()
}
const deleting = ref<AlertChannelDTO | null>(null)
const deleteOpen = computed({ get: () => !!deleting.value, set: (v) => !v && (deleting.value = null) })
async function remove() {
  const c = deleting.value
  if (!c) return
  deleting.value = null
  try {
    await $fetch(`/api/alert-channels/${c.id}`, { method: 'DELETE' })
    toast.add({ title: `${c.name} deleted`, color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
  await refresh()
}

// The sidebar's New menu and the palette open Settings > Alert channels with ?new=1.
useCreateIntent(openAdd, () => !!props.editable)
</script>

<template>
  <div class="space-y-3">
    <!-- In Settings the page says what channels are; on Paging this list explains itself. -->
    <p v-if="!editable" class="max-w-2xl text-sm text-muted">
      Where alerts go when a monitor goes down or comes back, and, if a channel takes them, when a ticket is Urgent or
      Emergency. Each monitor chooses its channels; each channel chooses its tickets.
    </p>
    <UButton
      v-else-if="channels.length"
      icon="i-lucide-plus"
      label="Add channel"
      class="max-sm:min-h-11"
      @click="openAdd"
    />
    <UAlert
      v-if="shownSecret"
      color="warning"
      variant="subtle"
      icon="i-lucide-key-round"
      title="Signing secret, shown once"
      :description="shownSecret"
      :close="true"
      @update:open="shownSecret = null"
    />
    <UEmpty
      v-if="!channels.length"
      variant="outline"
      icon="i-lucide-bell-ring"
      title="No alert channels yet"
      :description="
        editable
          ? 'Add Slack, Mattermost, email, WhatsApp, ntfy, a webhook or any HTTP request.'
          : 'An admin adds them under Settings > Alert channels.'
      "
      :actions="editable ? [{ label: 'Add channel', icon: 'i-lucide-plus', class: 'max-sm:min-h-11', onClick: openAdd }] : []"
    />
    <ul v-else class="divide-y divide-default rounded-lg border border-default">
      <li v-for="c in channels" :key="c.id" class="flex flex-wrap items-center gap-3 p-3">
        <UIcon :name="alertChannelTypes[c.type].icon" class="size-5 text-muted" />
        <div class="min-w-0 flex-1">
          <p class="font-medium text-highlighted">
            {{ c.name }}
            <span class="text-sm font-normal text-muted">· {{ alertChannelTypes[c.type].label }} · {{ c.target }}</span>
            <UBadge v-if="!c.enabled" label="Off" color="neutral" variant="subtle" size="sm" class="ml-1" />
          </p>
          <p v-if="c.lastError" class="flex items-center gap-1 text-sm text-error">
            <UIcon name="i-lucide-circle-alert" class="size-4 shrink-0" />Last attempt failed: {{ c.lastError }}
          </p>
          <p v-else-if="c.lastSentAt" class="text-xs text-muted">
            Last sent <NuxtTime :datetime="c.lastSentAt" relative />
          </p>
          <p v-if="!editable" class="text-xs text-muted">
            Tickets: {{ channelTicketRuleMeta[c.tickets].label.toLowerCase()
            }}<template v-if="c.tickets !== 'off'">
              · {{ channelContentLevelMeta[c.contentLevel].label }} content</template
            >
          </p>
        </div>
        <!-- The controls get their own line, so the channel's name and address keep theirs. -->
        <div v-if="editable" class="flex w-full flex-wrap items-center gap-2 pl-8">
          <USelect
            :model-value="c.tickets"
            :items="ticketRuleItems"
            size="sm"
            class="w-56"
            :aria-label="`Tickets ${c.name} gets`"
            @update:model-value="(v) => update(c, { tickets: v as ChannelTicketRule })"
          />
          <USelect
            v-if="c.tickets !== 'off'"
            :model-value="c.contentLevel"
            :items="contentLevelItems"
            size="sm"
            class="w-32"
            :aria-label="`How much of a ticket ${c.name} gets`"
            @update:model-value="(v) => update(c, { contentLevel: v as ChannelContentLevel })"
          />
          <UDropdownMenu :items="testItems(c)">
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              label="Send test"
              trailing-icon="i-lucide-chevron-down"
              :loading="testing === c.id"
            />
          </UDropdownMenu>
          <USwitch
            :model-value="c.enabled"
            :aria-label="`${c.name} on`"
            @update:model-value="(v: boolean) => update(c, { enabled: v })"
          />
          <UButton
            size="sm"
            color="error"
            variant="ghost"
            icon="i-lucide-trash-2"
            :aria-label="`Delete ${c.name}…`"
            class="ml-auto"
            @click="deleting = c"
          />
        </div>
      </li>
    </ul>

    <UModal v-if="editable" v-model:open="addOpen" title="Add alert channel">
      <template #body>
        <form id="channel-form" class="space-y-4" @submit.prevent="save">
          <UFormField label="Name" required
            ><UInput v-model="draft.name" placeholder="On-call Slack" required class="w-full"
          /></UFormField>
          <UFormField label="Type">
            <USelect v-model="draft.type" :items="typeItems" class="w-full" @update:model-value="draft.values = {}" />
          </UFormField>
          <UFormField
            v-for="f in alertChannelTypes[draft.type].fields"
            :key="`${draft.type}-${f.key}`"
            :label="f.label"
            :hint="f.optional ? 'Optional' : undefined"
          >
            <UTextarea
              v-if="f.textarea"
              v-model="draft.values[f.key]"
              :rows="3"
              :placeholder="f.placeholder"
              class="w-full font-mono text-xs"
            />
            <UInput
              v-else
              v-model="draft.values[f.key]"
              :type="f.secret ? 'password' : 'text'"
              autocomplete="off"
              :placeholder="f.placeholder"
              :required="!f.optional"
              class="w-full"
            />
          </UFormField>
          <p v-if="draft.type === 'http'" class="text-xs text-muted">
            Placeholders:
            <code v-pre
              >{{ monitor }} {{ status }} {{ kind }} {{ error }} {{ url }} {{ since }} {{ downFor }} {{ message }}
              {{ link }}</code
            >, and for tickets <code v-pre>{{ ticket }} {{ urgency }} {{ title }} {{ reporter }} {{ excerpt }}</code
            >. With a JSON content type, values are escaped for JSON; in the URL, they’re URL-encoded.
          </p>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Tickets" help="Also page this channel for these tickets"
              ><USelect v-model="draft.tickets" :items="ticketRuleItems" class="w-full"
            /></UFormField>
            <UFormField
              v-if="draft.tickets !== 'off'"
              label="Content"
              :help="channelContentLevelMeta[draft.contentLevel].description"
            >
              <USelect v-model="draft.contentLevel" :items="contentLevelItems" class="w-full" />
            </UFormField>
          </div>
          <p v-if="draft.type === 'apprise'" class="text-xs text-muted">
            Run
            <a href="https://github.com/caronc/apprise-api" target="_blank" rel="noopener noreferrer" class="underline"
              >Apprise API</a
            >
            to reach PagerDuty, Opsgenie, Pushover, Signal, Matrix, SMS and more.
          </p>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="addOpen = false" />
          <UButton type="submit" form="channel-form" label="Add channel" :loading="saving" />
        </div>
      </template>
    </UModal>

    <UModal
      v-if="editable"
      v-model:open="deleteOpen"
      title="Delete alert channel?"
      :description="deleting ? `Monitors stop alerting “${deleting.name}”.` : undefined"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="deleting = null" />
          <UButton label="Delete channel" color="error" icon="i-lucide-trash-2" @click="remove" />
        </div>
      </template>
    </UModal>
  </div>
</template>
