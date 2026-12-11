<script setup lang="ts">
/**
 * Settings > Paging settings (admins): limits for urgent tickets from people outside the team, the heartbeat that tells
 * another service Tenzi is running, then reminders, escalation and personal channels (PagingAdminSettings).
 * See docs/admin/paging.md.
 */
interface PagingSettings extends PagingCaps {
  heartbeat: { host: string; method: 'GET' | 'POST' } | null
  heartbeatStatus: { at: number; ok: boolean; error: string | null } | null
}
const toast = useToast()
const { data: paging, refresh } = await useFetch<PagingSettings>('/api/settings/paging', { key: 'settings-paging' })
const caps = ref<PagingCaps>({ ...DEFAULT_PAGING_CAPS })
const heartbeatDraft = ref<{ url: string; method: 'GET' | 'POST' }>({ url: '', method: 'GET' })
watch(
  paging,
  (p) => {
    if (!p) return
    const { guestTickets, customerPerHour, customerPerDay, customersPerHour } = p
    caps.value = { guestTickets, customerPerHour, customerPerDay, customersPerHour }
    heartbeatDraft.value = { url: '', method: p.heartbeat?.method ?? 'GET' }
  },
  { immediate: true },
)
const saving = ref(false)
const pinging = ref(false)
async function save(body: Record<string, unknown>, done: string) {
  saving.value = true
  try {
    paging.value = await $fetch<PagingSettings>('/api/settings/paging', { method: 'PATCH', body })
    toast.add({ title: done, color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
const saveCaps = () => save({ ...caps.value }, 'Paging limits saved')
const saveHeartbeat = () =>
  save(
    { heartbeat: { url: heartbeatDraft.value.url.trim() || undefined, method: heartbeatDraft.value.method } },
    'Heartbeat saved. It’s called after every run, each minute.',
  )
const removeHeartbeat = () => save({ heartbeat: null }, 'Heartbeat removed')
async function pingNow() {
  pinging.value = true
  try {
    const result = await $fetch<{ ok: boolean; error: string | null }>('/api/settings/paging/heartbeat', {
      method: 'POST',
    })
    toast.add({
      title: result.ok ? 'Heartbeat sent' : `Heartbeat failed: ${result.error}`,
      color: result.ok ? 'success' : 'error',
    })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    pinging.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <UAlert
      v-if="!paging"
      color="error"
      variant="subtle"
      icon="i-lucide-cloud-off"
      title="Couldn't load the paging settings"
      description="Check your connection, then try again."
      :actions="[
        {
          label: 'Try again',
          icon: 'i-lucide-rotate-cw',
          color: 'neutral',
          variant: 'outline',
          onClick: () => refresh(),
        },
      ]"
    />
    <template v-else>
      <section id="limits" class="space-y-4 rounded-lg border border-default p-4">
        <div>
          <h2 class="font-medium text-highlighted">Urgent tickets from people outside the team</h2>
          <p class="text-sm text-muted">
            Choose which tickets page a channel under
            <ULink to="/settings/alert-channels" class="text-primary">Alert channels</ULink>. The team raising urgency
            always pages. Customers choose urgency themselves, so their pages are limited. Past a limit, the ticket
            waits in Tenzi and each channel gets one summary an hour.
          </p>
        </div>
        <UCheckbox
          v-model="caps.guestTickets"
          label="Page for guests’ urgent tickets"
          description="Guests have no account, so anyone can open one. Off: their tickets reach the team in the app only."
        />
        <div class="grid gap-4 sm:grid-cols-3">
          <UFormField label="Per customer, an hour" help="A guest counts by network address"
            ><UInputNumber v-model="caps.customerPerHour" :min="0" :max="100" class="w-full"
          /></UFormField>
          <UFormField label="Per customer, a day"
            ><UInputNumber v-model="caps.customerPerDay" :min="0" :max="1000" class="w-full"
          /></UFormField>
          <UFormField label="All customers, an hour"
            ><UInputNumber v-model="caps.customersPerHour" :min="0" :max="1000" class="w-full"
          /></UFormField>
        </div>
        <p class="text-xs text-muted">
          Each ticket pages once per level: raising it from Urgent to Emergency pages again, lowering it never does.
          Each channel takes at most {{ CHANNEL_PAGE_LIMIT }} ticket pages in {{ CHANNEL_WINDOW_MS / 60_000 }} minutes,
          then one summary.
        </p>
        <UButton label="Save limits" :loading="saving" @click="saveCaps" />
      </section>

      <section id="heartbeat" class="space-y-4 rounded-lg border border-default p-4">
        <div>
          <h2 class="font-medium text-highlighted">Heartbeat</h2>
          <p class="text-sm text-muted">
            Tenzi can’t alert you when Tenzi itself is down. Give it a heartbeat or push URL from Healthchecks.io,
            Better Stack or Uptime Kuma: Tenzi calls it every minute after its checks run, and that service alerts you
            when the calls stop.
          </p>
        </div>
        <p v-if="paging.heartbeat" class="text-sm">
          Calling <strong>{{ paging.heartbeat.host }}</strong> ({{ paging.heartbeat.method }}).
          <template v-if="paging.heartbeatStatus">
            <span v-if="paging.heartbeatStatus.ok" class="text-success"
              >Last call answered <NuxtTime :datetime="paging.heartbeatStatus.at" relative />.</span
            >
            <span v-else class="text-error"
              >Last call failed <NuxtTime :datetime="paging.heartbeatStatus.at" relative />:
              {{ paging.heartbeatStatus.error }}</span
            >
          </template>
          <span v-else class="text-muted">Not called yet.</span>
        </p>
        <div class="grid gap-4 sm:grid-cols-[1fr_8rem]">
          <UFormField label="Heartbeat URL" :hint="paging.heartbeat ? 'Stored — leave empty to keep' : undefined">
            <UInput
              v-model="heartbeatDraft.url"
              type="url"
              autocomplete="off"
              placeholder="https://hc-ping.com/…"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Method"
            ><USelect v-model="heartbeatDraft.method" :items="['GET', 'POST']" class="w-full"
          /></UFormField>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton
            label="Save heartbeat"
            :loading="saving"
            :disabled="!paging.heartbeat && !heartbeatDraft.url.trim()"
            @click="saveHeartbeat"
          />
          <UButton
            v-if="paging.heartbeat"
            label="Call it now"
            color="neutral"
            variant="outline"
            :loading="pinging"
            @click="pingNow"
          />
          <UButton
            v-if="paging.heartbeat"
            label="Remove heartbeat"
            color="error"
            variant="ghost"
            @click="removeHeartbeat"
          />
        </div>
      </section>

      <PagingAdminSettings />
    </template>
  </div>
</template>
