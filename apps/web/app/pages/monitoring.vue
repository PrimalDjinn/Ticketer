<script setup lang="ts">
/**
 * Monitoring: whether services are up, and their history. Pages are on /paging; alert channels and paging settings are
 * in Settings. Links sent before they moved (`?tab=pages&page=…`, `?tab=channels`, `?tab=paging`) redirect.
 * See docs/admin/monitoring.md.
 */
definePageMeta({
  middleware: [
    'auth',
    'internal',
    (to) => {
      const tab = to.query.tab
      if (tab === 'pages') {
        // Pages moved for good, for everyone: a permanent redirect, keeping `page` (one page's timeline).
        const { tab: _tab, ...query } = to.query
        return navigateTo({ path: '/paging', query }, { redirectCode: 301 })
      }
      if (tab !== 'channels' && tab !== 'paging') return
      // The others depend on who you are, so they're temporary and never stored: a browser or a shared cache mustn't
      // keep one person's redirect for the next.
      if (import.meta.server) useResponseHeader('cache-control').value = 'private, no-store'
      const admin = !!useUserSession().user.value?.isAdmin
      if (tab === 'channels') return navigateTo(admin ? '/settings/alert-channels' : { path: '/paging', hash: '#channels' }, { redirectCode: 302 })
      if (tab === 'paging') return navigateTo(admin ? '/settings/paging' : '/paging', { redirectCode: 302 })
    },
  ],
})
useSeoMeta({ title: 'Monitoring' })

type MonitorView = MonitorDTO & { days: MonitorDayDTO[] }
const toast = useToast()
const { admin, staff } = useAccess()
const { data, refresh } = await useFetch<{ monitors: MonitorView[] }>('/api/monitors', { default: () => ({ monitors: [] }) })
// For the editor's channel picker and each monitor's "alerts" line (alert channels are managed in Settings).
const { data: channels } = await useFetch<AlertChannelDTO[]>('/api/alert-channels', { key: 'alert-channels', default: () => [] })
// Checks run every minute: keep the page current while it's open.
const timer = ref<ReturnType<typeof setInterval>>()
onMounted(() => (timer.value = setInterval(() => refresh(), 30_000)))
onBeforeUnmount(() => clearInterval(timer.value))

const STATE = {
  up: { label: 'Up', dot: 'bg-success', text: 'text-success' },
  degraded: { label: 'Degraded', dot: 'bg-warning', text: 'text-warning' },
  down: { label: 'Down', dot: 'bg-error', text: 'text-error' },
  pending: { label: 'Waiting for the first check', dot: 'bg-accented', text: 'text-muted' },
  paused: { label: 'Paused', dot: 'bg-accented', text: 'text-muted' },
}
const stateOf = (m: MonitorDTO) => (!m.enabled ? 'paused' : m.state === 'up' && m.degraded ? 'degraded' : m.state)
const pct = (u: number | null) => (u === null ? '—' : `${(Math.floor(u * 10000) / 100).toFixed(2)}%`)
const counts = computed(() => ({
  down: data.value.monitors.filter((m) => m.enabled && m.state === 'down').length,
  up: data.value.monitors.filter((m) => m.enabled && m.state === 'up').length,
}))
function barClass(d: MonitorDayDTO) {
  if (d.uptime === null) return 'bg-accented/60'
  return d.uptime >= 0.999 ? 'bg-success' : d.uptime >= 0.95 ? 'bg-warning' : 'bg-error'
}
const barTitle = (d: MonitorDayDTO) => (d.uptime === null ? `${d.day}: no data` : `${d.day}: ${pct(d.uptime)} up${d.downMinutes ? `, down ${d.downMinutes} min` : ''}`)

// --- following and paging ---------------------------------------------------------------------------------------------
const followBusy = ref<number | null>(null)
async function toggleFollow(m: MonitorDTO) {
  followBusy.value = m.id
  try {
    const url: string = '/api/monitors/' + m.id + '/follow'
    await $fetch<unknown>(url, { method: m.following ? 'DELETE' : 'POST' })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    followBusy.value = null
  }
}
const pageMonitor = ref<MonitorDTO | null>(null)
const pageMonitorOpen = computed({ get: () => !!pageMonitor.value, set: (v) => !v && (pageMonitor.value = null) })

// --- detail -----------------------------------------------------------------------------------------------------------
interface Detail {
  checks: { at: string; ok: boolean; ms: number | null; status: number | null; error: string | null }[]
  outages: { startedAt: string; endedAt: string | null; error: string | null }[]
}
const open = ref<number | null>(null)
const detail = ref<Detail | null>(null)
async function toggleDetail(id: number) {
  if (open.value === id) return (open.value = null)
  open.value = id
  detail.value = null
  detail.value = await $fetch<Detail>(`/api/monitors/${id}`)
}
const chart = computed(() => {
  const checks = detail.value?.checks ?? []
  if (checks.length < 2) return null
  const max = Math.max(...checks.map((c) => c.ms ?? 0), 1)
  const points = checks.map((c, i) => `${(i / (checks.length - 1)) * 100},${40 - ((c.ms ?? 0) / max) * 38}`).join(' ')
  const fails = checks.map((c, i) => ({ x: (i / (checks.length - 1)) * 100, ok: c.ok })).filter((c) => !c.ok)
  return { points, fails, max }
})
const minutesBetween = (a: string, b: string | null) => Math.max(1, Math.round(((b ? new Date(b).getTime() : Date.now()) - new Date(a).getTime()) / 60_000))

// --- monitor editor ---------------------------------------------------------------------------------------------------
const INTERVALS = [
  { value: 60, label: 'Every minute' },
  { value: 120, label: 'Every 2 minutes' },
  { value: 300, label: 'Every 5 minutes' },
  { value: 600, label: 'Every 10 minutes' },
  { value: 1800, label: 'Every 30 minutes' },
  { value: 3600, label: 'Every hour' },
]
function blank() {
  return {
    name: '',
    publicName: '',
    group: '',
    type: 'http' as 'http' | 'keyword',
    url: 'https://',
    method: 'GET' as 'GET' | 'HEAD' | 'POST',
    headersText: '',
    statusMin: 200,
    statusMax: 399,
    keyword: '',
    keywordAbsent: false,
    timeoutMs: 10_000,
    intervalSec: 60,
    confirmAfter: 2,
    degradedMs: null as number | null,
    public: false,
    enabled: true,
    channelIds: [] as number[],
    remindMinutes: null as number | null,
    severity: 'critical' as PageSeverity,
  }
}
const editing = ref<MonitorDTO | null>(null)
const formOpen = ref(false)
const draft = ref(blank())
const saving = ref(false)
const trying = ref(false)
const tryResult = ref<{ ok: boolean; status: number | null; ms: number; error: string | null } | null>(null)
function openCreate() {
  editing.value = null
  draft.value = blank()
  tryResult.value = null
  formOpen.value = true
}
// New > Monitor in the sidebar opens Monitoring with ?new=1.
useCreateIntent(openCreate, admin)
function openEdit(m: MonitorDTO) {
  editing.value = m
  draft.value = { ...blank(), ...m, publicName: m.publicName ?? '', group: m.group ?? '', keyword: m.keyword ?? '', headersText: '' }
  tryResult.value = null
  formOpen.value = true
}
/** Headers as "Name: value" lines. Empty while editing keeps the stored ones. */
function parseHeaders(text: string): Record<string, string> | undefined {
  if (!text.trim()) return editing.value ? undefined : {}
  return Object.fromEntries(
    text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]),
  )
}
function body() {
  const d = draft.value
  return {
    name: d.name,
    publicName: d.publicName.trim() || null,
    group: d.group.trim() || null,
    type: d.type,
    url: d.url.trim(),
    method: d.method,
    headers: parseHeaders(d.headersText),
    statusMin: d.statusMin,
    statusMax: d.statusMax,
    keyword: d.type === 'keyword' ? d.keyword : null,
    keywordAbsent: d.keywordAbsent,
    timeoutMs: d.timeoutMs,
    intervalSec: d.intervalSec,
    confirmAfter: d.confirmAfter,
    degradedMs: d.degradedMs || null,
    public: d.public,
    enabled: d.enabled,
    channelIds: d.channelIds,
    remindMinutes: d.remindMinutes || null,
    severity: d.severity,
  }
}
async function tryIt() {
  trying.value = true
  try {
    tryResult.value = await $fetch<{ ok: boolean; status: number | null; ms: number; error: string | null }>('/api/monitors/try', { method: 'POST', body: { ...body(), name: body().name || 'Try' } })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    trying.value = false
  }
}
async function save() {
  saving.value = true
  try {
    // A plain string keeps $fetch's route typing shallow (TS2321 with template literals here).
    const url: string = editing.value ? '/api/monitors/' + editing.value.id : '/api/monitors'
    await $fetch<unknown>(url, { method: editing.value ? 'PUT' : 'POST', body: body() })
    formOpen.value = false
    toast.add({ title: editing.value ? 'Monitor saved' : 'Monitor added. The first check runs within a minute.', color: 'success' })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
const deleting = ref<MonitorDTO | null>(null)
const deleteOpen = computed({ get: () => !!deleting.value, set: (v) => !v && (deleting.value = null) })
async function removeMonitor() {
  if (!deleting.value) return
  await $fetch(`/api/monitors/${deleting.value.id}`, { method: 'DELETE' }).catch((e) => toast.add({ title: errorMessage(e), color: 'error' }))
  deleting.value = null
  await refresh()
}
const channelItems = computed(() => channels.value.map((c) => ({ value: c.id, label: `${c.name} (${alertChannelTypes[c.type].label})${c.enabled ? '' : ' · off'}` })))
/** Nobody outside Tenzi hears about an outage when the monitor has no channel that's on. */
const noChannels = computed(() => !draft.value.channelIds.some((id) => channels.value.find((c) => c.id === id)?.enabled))
</script>

<template>
  <UDashboardPanel id="monitoring">
    <template #header>
      <AppNavbar title="Monitoring">
        <template #right>
          <UButton to="/paging" icon="i-lucide-siren" label="Paging" color="neutral" variant="ghost" :ui="{ label: 'hidden md:inline' }" aria-label="Paging" class="max-sm:size-11 max-sm:justify-center" />
          <UButton v-if="admin" to="/settings/alert-channels" icon="i-lucide-bell-ring" label="Alert channels" color="neutral" variant="outline" :ui="{ label: 'hidden md:inline' }" aria-label="Alert channels" class="max-sm:size-11 max-sm:justify-center" />
          <UButton v-if="admin" icon="i-lucide-plus" label="Add monitor" aria-label="Add monitor" :ui="{ label: 'hidden min-[360px]:inline' }" class="max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center" @click="openCreate" />
        </template>
      </AppNavbar>
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-5xl space-y-4">
        <p v-if="data.monitors.length" class="text-sm text-muted">
            <span :class="counts.down ? 'font-medium text-error' : ''">{{ counts.down }} down</span> · {{ counts.up }} up · checked every minute or as set
          </p>
          <UEmpty
            v-else
            icon="i-lucide-activity"
            title="No monitors yet"
            :description="admin ? 'Add a website or API to check. Tenzi checks it on a schedule and alerts you when it goes down.' : 'An admin can add services to check.'"
          />

          <div v-for="m in data.monitors" :key="m.id" class="rounded-lg border border-default">
            <button type="button" class="flex w-full items-start gap-3 p-4 text-left" :aria-expanded="open === m.id" @click="toggleDetail(m.id)">
              <span class="mt-1.5 size-2.5 shrink-0 rounded-full" :class="STATE[stateOf(m)].dot" aria-hidden="true" />
              <span class="min-w-0 flex-1 space-y-2">
                <span class="flex flex-wrap items-center gap-2">
                  <span class="font-medium text-highlighted">{{ m.name }}</span>
                  <UBadge v-if="m.public" label="Public" size="sm" color="info" variant="subtle" />
                  <UBadge v-if="m.severity === 'urgent'" label="Urgent" size="sm" color="warning" variant="subtle" />
                  <UBadge v-if="m.following" label="Following" size="sm" color="neutral" variant="subtle" icon="i-lucide-bell" />
                  <span class="text-sm" :class="STATE[stateOf(m)].text">{{ STATE[stateOf(m)].label }}</span>
                  <span v-if="m.stateSince && m.enabled && m.state !== 'pending'" class="text-xs text-dimmed">since <NuxtTime :datetime="m.stateSince" relative /></span>
                </span>
                <span class="block truncate text-xs text-muted">{{ m.method }} {{ m.url }}</span>
                <span v-if="m.state === 'down' && m.lastError" class="block text-sm text-error">{{ m.lastError }}</span>
                <span class="flex h-5 items-stretch gap-px" role="img" :aria-label="`${m.name}: ${pct(m.uptime30d)} over 30 days`">
                  <span v-for="d in m.days" :key="d.day" class="flex-1 rounded-[1px]" :class="barClass(d)" :title="barTitle(d)" />
                </span>
              </span>
              <span class="hidden w-40 shrink-0 space-y-0.5 text-right text-xs text-muted sm:block">
                <span class="block">24 h: <strong class="text-default">{{ pct(m.uptime24h) }}</strong></span>
                <span class="block">30 days: <strong class="text-default">{{ pct(m.uptime30d) }}</strong></span>
                <span v-if="m.lastMs !== null" class="block">{{ m.lastMs }} ms</span>
              </span>
            </button>

            <div v-if="open === m.id" class="space-y-4 border-t border-default p-4 text-sm">
              <PagingBanner subject-type="monitor" :subject-id="m.id" :label="m.name" />
              <p v-if="!detail" class="text-muted">Loading…</p>
              <template v-else>
                <div v-if="chart">
                  <p class="mb-1 text-xs text-muted">Response time, last 24 hours (max {{ chart.max }} ms)</p>
                  <svg viewBox="0 0 100 40" preserveAspectRatio="none" class="h-24 w-full" role="img" aria-label="Response time chart">
                    <line v-for="(f, i) in chart.fails" :key="i" :x1="f.x" :x2="f.x" y1="0" y2="40" class="stroke-error/40" stroke-width="0.6" vector-effect="non-scaling-stroke" />
                    <polyline :points="chart.points" fill="none" class="stroke-primary" stroke-width="1.5" vector-effect="non-scaling-stroke" />
                  </svg>
                </div>
                <div>
                  <p class="mb-1 font-medium text-default">Outages</p>
                  <p v-if="!detail.outages.length" class="text-muted">None recorded.</p>
                  <ul v-else class="space-y-1">
                    <li v-for="o in detail.outages" :key="o.startedAt" class="flex flex-wrap gap-x-2 text-muted">
                      <span class="text-default"><NuxtTime :datetime="o.startedAt" date-style="medium" time-style="short" /></span>
                      <span>{{ o.endedAt ? `down ${minutesBetween(o.startedAt, o.endedAt)} min` : `down for ${minutesBetween(o.startedAt, null)} min so far` }}</span>
                      <span v-if="o.error">· {{ o.error }}</span>
                    </li>
                  </ul>
                </div>
                <p class="text-xs text-muted">
                  {{ INTERVALS.find((i) => i.value === m.intervalSec)?.label }} · down after {{ m.confirmAfter }} failed check{{ m.confirmAfter === 1 ? '' : 's' }} ·
                  alerts: {{ m.channelIds.map((id) => channels.find((c) => c.id === id)?.name).filter(Boolean).join(', ') || 'none' }}
                  <span v-if="!m.channelIds.some((id) => channels.find((c) => c.id === id)?.enabled)" class="text-warning">· no alert channel: only people’s own pages go out</span>
                </p>
                <p class="text-xs text-muted">
                  Pages: {{ pageSeverityMeta[m.severity].label }} · {{ m.followers === 1 ? '1 follower' : `${m.followers} followers` }}
                </p>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    size="sm"
                    color="neutral"
                    :variant="m.following ? 'soft' : 'outline'"
                    :icon="m.following ? 'i-lucide-bell-off' : 'i-lucide-bell'"
                    :label="m.following ? 'Unfollow' : 'Follow'"
                    :loading="followBusy === m.id"
                    @click="toggleFollow(m)"
                  />
                  <UButton v-if="staff" size="sm" color="neutral" variant="outline" icon="i-lucide-siren" label="Page the team" @click="pageMonitor = m" />
                </div>
                <div v-if="admin" class="flex gap-2">
                  <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-pencil" label="Edit" @click="openEdit(m)" />
                  <UButton size="sm" color="error" variant="ghost" icon="i-lucide-trash-2" label="Delete" @click="deleting = m" />
                </div>
              </template>
            </div>
          </div>
      </div>

      <PagingPageTeamModal v-if="pageMonitor" v-model:open="pageMonitorOpen" subject-type="monitor" :subject-id="pageMonitor.id" :label="pageMonitor.name" />

      <!-- Monitor editor -->
      <UModal v-model:open="formOpen" :title="editing ? 'Edit monitor' : 'Add monitor'" :ui="{ content: 'sm:max-w-2xl' }">
        <template #body>
          <form id="monitor-form" class="space-y-4" @submit.prevent="save">
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Name" required><UInput v-model="draft.name" placeholder="API" required class="w-full" /></UFormField>
              <UFormField label="Group" hint="Optional"><UInput v-model="draft.group" placeholder="Production" class="w-full" /></UFormField>
            </div>
            <div class="grid gap-4 sm:grid-cols-[8rem_1fr]">
              <UFormField label="Method"><USelect v-model="draft.method" :items="['GET', 'HEAD', 'POST']" class="w-full" /></UFormField>
              <UFormField label="URL" required><UInput v-model="draft.url" type="url" placeholder="https://api.example.com/health" required class="w-full" /></UFormField>
            </div>
            <div class="grid gap-4 sm:grid-cols-3">
              <UFormField label="Check"><USelect v-model="draft.intervalSec" :items="INTERVALS" class="w-full" /></UFormField>
              <UFormField label="Down after" help="Failed checks in a row">
                <UInputNumber v-model="draft.confirmAfter" :min="1" :max="10" class="w-full" />
              </UFormField>
              <UFormField label="Timeout (ms)"><UInputNumber v-model="draft.timeoutMs" :min="1000" :max="30000" :step="1000" class="w-full" /></UFormField>
            </div>
            <div class="grid gap-4 sm:grid-cols-3">
              <UFormField label="Up when status ≥"><UInputNumber v-model="draft.statusMin" :min="100" :max="599" class="w-full" /></UFormField>
              <UFormField label="and ≤"><UInputNumber v-model="draft.statusMax" :min="100" :max="599" class="w-full" /></UFormField>
              <UFormField label="Degraded above (ms)" hint="Optional"><UInputNumber v-model="draft.degradedMs" :min="100" class="w-full" /></UFormField>
            </div>
            <UCheckbox :model-value="draft.type === 'keyword'" label="Also check the response text" @update:model-value="(v) => (draft.type = v ? 'keyword' : 'http')" />
            <div v-if="draft.type === 'keyword'" class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Text"><UInput v-model="draft.keyword" placeholder="ok" class="w-full" /></UFormField>
              <UFormField label="Up when the text">
                <USelect
                  :model-value="draft.keywordAbsent ? 'absent' : 'present'"
                  :items="[{ value: 'present', label: 'Is in the response' }, { value: 'absent', label: 'Isn’t in the response' }]"
                  class="w-full"
                  @update:model-value="(v) => (draft.keywordAbsent = v === 'absent')"
                />
              </UFormField>
            </div>
            <UFormField label="Request headers" :hint="editing?.hasHeaders ? 'Stored — leave empty to keep' : 'Optional'" help="One per line, like Authorization: Bearer …. Stored encrypted.">
              <UTextarea v-model="draft.headersText" :rows="2" class="w-full font-mono text-xs" />
            </UFormField>
            <fieldset class="space-y-3">
              <legend class="text-sm font-medium text-default">Alerts</legend>
              <USelectMenu v-model="draft.channelIds" :items="channelItems" value-key="value" multiple placeholder="Choose channels" class="w-full" aria-label="Alert channels" />
              <UAlert
                v-if="noChannels"
                color="warning"
                variant="subtle"
                icon="i-lucide-triangle-alert"
                title="No alert channel"
                :description="`${channels.length ? 'Choose a channel that’s on' : 'An admin adds alert channels in Settings › Alert channels'}, so an outage reaches a shared place. Without one, only the in-app notification and people’s own pages (Account > Paging) go out.`"
              />
              <UFormField label="Remind every (minutes) while down" hint="Optional"><UInputNumber v-model="draft.remindMinutes" :min="5" class="w-40" /></UFormField>
              <UFormField label="Severity" help="For people’s own pages: Critical goes through quiet hours, Urgent waits for them to end.">
                <USelect
                  v-model="draft.severity"
                  :items="[
                    { value: 'critical', label: 'Critical' },
                    { value: 'urgent', label: 'Urgent' },
                  ]"
                  class="w-40"
                />
              </UFormField>
            </fieldset>
            <fieldset class="space-y-3">
              <legend class="text-sm font-medium text-default">Status page</legend>
              <UCheckbox v-model="draft.public" label="Show on the public status page" />
              <UFormField v-if="draft.public" label="Public name" help="Shown instead of the name. The address is never shown.">
                <UInput v-model="draft.publicName" :placeholder="draft.name || 'API'" class="w-full" />
              </UFormField>
            </fieldset>
            <UCheckbox v-model="draft.enabled" label="Checking on" />
            <div class="flex flex-wrap items-center gap-3">
              <UButton type="button" color="neutral" variant="outline" icon="i-lucide-play" label="Try it" :loading="trying" @click="tryIt" />
              <span v-if="tryResult" class="text-sm" :class="tryResult.ok ? 'text-success' : 'text-error'">
                {{ tryResult.ok ? 'Up' : 'Down' }}{{ tryResult.status ? ` · ${tryResult.status}` : '' }} · {{ tryResult.ms }} ms{{ tryResult.error ? ` · ${tryResult.error}` : '' }}
              </span>
            </div>
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="formOpen = false" />
            <UButton type="submit" form="monitor-form" :label="editing ? 'Save' : 'Add monitor'" :loading="saving" />
          </div>
        </template>
      </UModal>

      <UModal v-model:open="deleteOpen" title="Delete monitor?" :description="deleting ? `“${deleting.name}” and its history are removed.` : undefined">
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="deleting = null" />
            <UButton label="Delete" color="error" @click="removeMonitor" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
