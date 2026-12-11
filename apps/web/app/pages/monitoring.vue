<script setup lang="ts">
/** Monitoring: whether services are up, their history, and where alerts go. See docs/admin/monitoring.md. */
definePageMeta({ middleware: ['auth', 'internal'] })
useSeoMeta({ title: 'Monitoring' })

type MonitorView = MonitorDTO & { days: MonitorDayDTO[] }
const toast = useToast()
const { admin, staff } = useAccess()
const { data, refresh } = await useFetch<{ monitors: MonitorView[] }>('/api/monitors', { default: () => ({ monitors: [] }) })
const { data: channels, refresh: refreshChannels } = await useFetch<AlertChannelDTO[]>('/api/alert-channels', { default: () => [] })
// Checks run every minute: keep the page current while it's open.
const timer = ref<ReturnType<typeof setInterval>>()
onMounted(() => (timer.value = setInterval(() => refresh(), 30_000)))
onBeforeUnmount(() => clearInterval(timer.value))

// The tab lives in the URL and only there: `?tab=pages` (the sidebar's Paging, and links in pages' messages, with
// `&page=<id>` for one page), `?tab=channels` (notifications about a failing channel), `?tab=paging` (admins). No or an
// unknown tab is Monitors. Choosing a tab replaces the URL, so Back leaves Monitoring instead of stepping through tabs.
const route = useRoute()
const router = useRouter()
type Tab = 'monitors' | 'pages' | 'channels' | 'paging'
const tabFrom = (t: unknown): Tab => (t === 'channels' || t === 'pages' || (t === 'paging' && admin.value) ? t : 'monitors')
const tab = computed<Tab>({
  get: () => tabFrom(route.query.tab),
  set: (value) => {
    if (value === tab.value) return
    // `page` belongs to the Pages tab: it opens one page's timeline.
    const { tab: _tab, page: _page, ...query } = route.query
    router.replace({ query: value === 'monitors' ? query : { ...query, tab: value } })
  },
})
const tabs = computed(() => [
  { label: 'Monitors', value: 'monitors', icon: 'i-lucide-activity' },
  { label: 'Pages', value: 'pages', icon: 'i-lucide-siren' },
  { label: 'Alert channels', value: 'channels', icon: 'i-lucide-bell-ring' },
  ...(admin.value ? [{ label: 'Paging', value: 'paging', icon: 'i-lucide-settings-2' }] : []),
])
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
useCreateIntent(() => {
  tab.value = 'monitors'
  openCreate()
}, admin)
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
const channelItems = computed(() => channels.value.map((c) => ({ value: c.id, label: `${c.name} (${CHANNEL_TYPES[c.type].label})${c.enabled ? '' : ' · off'}` })))
/** Nobody outside Tenzi hears about an outage when the monitor has no channel that's on. */
const noChannels = computed(() => !draft.value.channelIds.some((id) => channels.value.find((c) => c.id === id)?.enabled))

// --- channels ---------------------------------------------------------------------------------------------------------
type ChannelType = AlertChannelDTO['type']
const CHANNEL_TYPES: Record<ChannelType, { label: string; icon: string; fields: { key: string; label: string; placeholder?: string; secret?: boolean; list?: boolean; textarea?: boolean; optional?: boolean }[] }> = {
  slack: { label: 'Slack', icon: 'i-simple-icons-slack', fields: [{ key: 'url', label: 'Incoming webhook URL', placeholder: 'https://hooks.slack.com/services/…', secret: true }] },
  mattermost: { label: 'Mattermost', icon: 'i-simple-icons-mattermost', fields: [{ key: 'url', label: 'Incoming webhook URL', placeholder: 'https://chat.example.com/hooks/…', secret: true }, { key: 'channel', label: 'Channel', optional: true }] },
  discord: { label: 'Discord', icon: 'i-simple-icons-discord', fields: [{ key: 'url', label: 'Webhook URL', placeholder: 'https://discord.com/api/webhooks/…', secret: true }] },
  teams: { label: 'Microsoft Teams', icon: 'i-lucide-users', fields: [{ key: 'url', label: 'Incoming webhook or workflow URL', secret: true }] },
  telegram: { label: 'Telegram', icon: 'i-simple-icons-telegram', fields: [{ key: 'botToken', label: 'Bot token', secret: true }, { key: 'chatId', label: 'Chat ID' }] },
  ntfy: { label: 'ntfy', icon: 'i-lucide-bell-ring', fields: [{ key: 'url', label: 'Topic URL', placeholder: 'https://ntfy.sh/your-topic' }, { key: 'token', label: 'Access token', secret: true, optional: true }] },
  email: { label: 'Email', icon: 'i-lucide-mail', fields: [{ key: 'to', label: 'Addresses, one per line', list: true, textarea: true }] },
  whatsapp: {
    label: 'WhatsApp (Meta)',
    icon: 'i-simple-icons-whatsapp',
    fields: [
      { key: 'phoneNumberId', label: 'Phone number ID' },
      { key: 'accessToken', label: 'Access token', secret: true },
      { key: 'to', label: 'Numbers, one per line', list: true, textarea: true, placeholder: '+254700000000' },
      { key: 'template', label: 'Approved template name', optional: true },
      { key: 'language', label: 'Template language', optional: true, placeholder: 'en' },
    ],
  },
  twilio: {
    label: 'WhatsApp or SMS (Twilio)',
    icon: 'i-lucide-message-square-text',
    fields: [
      { key: 'accountSid', label: 'Account SID' },
      { key: 'authToken', label: 'Auth token', secret: true },
      { key: 'from', label: 'From', placeholder: 'whatsapp:+14155238886 or +15551234567' },
      { key: 'to', label: 'To, one per line', list: true, textarea: true, placeholder: 'whatsapp:+254700000000' },
    ],
  },
  apprise: {
    label: 'Apprise (100+ services)',
    icon: 'i-lucide-megaphone',
    fields: [
      { key: 'url', label: 'Apprise API address', placeholder: 'https://apprise.example.com' },
      { key: 'urls', label: 'Apprise URLs', optional: true, secret: true, placeholder: 'pover://user@token, pagerduty://…' },
      { key: 'key', label: 'Or a stored configuration key', optional: true },
      { key: 'token', label: 'Bearer token', optional: true, secret: true },
    ],
  },
  webhook: { label: 'Signed webhook', icon: 'i-lucide-webhook', fields: [{ key: 'url', label: 'URL' }] },
  http: {
    label: 'Custom HTTP request',
    icon: 'i-lucide-send',
    fields: [
      { key: 'url', label: 'URL', placeholder: 'https://api.example.com/page?service={{monitor}}' },
      { key: 'method', label: 'Method', placeholder: 'POST' },
      { key: 'headers', label: 'Headers, one per line', textarea: true, optional: true, secret: true, placeholder: 'Content-Type: application/json\nAuthorization: Bearer …' },
      { key: 'body', label: 'Body', textarea: true, optional: true, placeholder: '{ "text": "{{message}}", "service": "{{monitor}}", "status": "{{status}}" }' },
    ],
  },
}
const typeItems = Object.entries(CHANNEL_TYPES).map(([value, t]) => ({ value, label: t.label, icon: t.icon }))
const channelOpen = ref(false)
const ticketRuleItems = CHANNEL_TICKET_RULES.map((value) => ({ value, label: channelTicketRuleMeta[value].label }))
const contentLevelItems = CHANNEL_CONTENT_LEVELS.map((value) => ({ value, label: channelContentLevelMeta[value].label, description: channelContentLevelMeta[value].description }))
const channelDraft = ref<{ name: string; type: ChannelType; values: Record<string, string>; tickets: ChannelTicketRule; contentLevel: ChannelContentLevel }>({ name: '', type: 'slack', values: {}, tickets: 'off', contentLevel: 'minimal' })
const channelSaving = ref(false)
const shownSecret = ref<string | null>(null)
function openChannel() {
  channelDraft.value = { name: '', type: 'slack', values: {}, tickets: 'off', contentLevel: 'minimal' }
  channelOpen.value = true
}
function channelConfig() {
  const d = channelDraft.value
  const config: Record<string, unknown> = { type: d.type }
  for (const f of CHANNEL_TYPES[d.type].fields) {
    const raw = (d.values[f.key] ?? '').trim()
    if (!raw && f.optional) continue
    if (f.list) config[f.key] = raw.split('\n').map((s) => s.trim()).filter(Boolean)
    else if (d.type === 'http' && f.key === 'headers')
      config.headers = Object.fromEntries(raw.split('\n').filter((l) => l.includes(':')).map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]))
    else if (d.type === 'http' && f.key === 'method') config.method = (raw || 'POST').toUpperCase()
    else config[f.key] = raw
  }
  return config
}
async function saveChannel() {
  channelSaving.value = true
  try {
    const result = await $fetch<{ channel: AlertChannelDTO; secret: string | null }>('/api/alert-channels', {
      method: 'POST',
      body: { name: channelDraft.value.name, tickets: channelDraft.value.tickets, contentLevel: channelDraft.value.contentLevel, config: channelConfig() },
    })
    channelOpen.value = false
    shownSecret.value = result.secret
    await refreshChannels()
    toast.add({ title: 'Channel added. Send a test to check it.', color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    channelSaving.value = false
  }
}
const testing = ref<number | null>(null)
async function testChannel(c: AlertChannelDTO, kind: 'monitor' | 'ticket') {
  testing.value = c.id
  try {
    await $fetch(`/api/alert-channels/${c.id}/test`, { method: 'POST', body: { kind } })
    toast.add({ title: kind === 'ticket' ? `Test ticket page sent to ${c.name}` : `Test alert sent to ${c.name}`, color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    testing.value = null
    await refreshChannels()
  }
}
const testItems = (c: AlertChannelDTO) => [
  { label: 'Monitor alert', icon: 'i-lucide-activity', onSelect: () => testChannel(c, 'monitor') },
  { label: 'Urgent ticket page', icon: 'i-lucide-siren', onSelect: () => testChannel(c, 'ticket') },
]
async function updateChannel(c: AlertChannelDTO, body: { enabled?: boolean; tickets?: ChannelTicketRule; contentLevel?: ChannelContentLevel }) {
  await $fetch(`/api/alert-channels/${c.id}`, { method: 'PATCH', body }).catch((e) => toast.add({ title: errorMessage(e), color: 'error' }))
  await refreshChannels()
}
// --- paging settings (admins) ------------------------------------------------------------------------------------------
interface PagingSettings extends PagingCaps {
  heartbeat: { host: string; method: 'GET' | 'POST' } | null
  heartbeatStatus: { at: number; ok: boolean; error: string | null } | null
}
const paging = ref<PagingSettings | null>(null)
const caps = ref<PagingCaps>({ ...DEFAULT_PAGING_CAPS })
const heartbeatDraft = ref<{ url: string; method: 'GET' | 'POST' }>({ url: '', method: 'GET' })
const pagingSaving = ref(false)
const pinging = ref(false)
async function loadPaging() {
  paging.value = await $fetch<PagingSettings>('/api/settings/paging')
  const { guestTickets, customerPerHour, customerPerDay, customersPerHour } = paging.value
  caps.value = { guestTickets, customerPerHour, customerPerDay, customersPerHour }
  heartbeatDraft.value = { url: '', method: paging.value.heartbeat?.method ?? 'GET' }
}
watch(tab, (t) => t === 'paging' && admin.value && !paging.value && loadPaging().catch((e) => toast.add({ title: errorMessage(e), color: 'error' })), { immediate: true })
async function savePaging(body: Record<string, unknown>, done: string) {
  pagingSaving.value = true
  try {
    paging.value = await $fetch<PagingSettings>('/api/settings/paging', { method: 'PATCH', body })
    heartbeatDraft.value.url = ''
    toast.add({ title: done, color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    pagingSaving.value = false
  }
}
const saveCaps = () => savePaging({ ...caps.value }, 'Paging rules saved')
const saveHeartbeat = () => savePaging({ heartbeat: { url: heartbeatDraft.value.url.trim() || undefined, method: heartbeatDraft.value.method } }, 'Heartbeat saved. It’s called after every run, each minute.')
const removeHeartbeat = () => savePaging({ heartbeat: null }, 'Heartbeat removed')
async function pingNow() {
  pinging.value = true
  try {
    const result = await $fetch<{ ok: boolean; error: string | null }>('/api/settings/paging/heartbeat', { method: 'POST' })
    toast.add({ title: result.ok ? 'Heartbeat sent' : `Heartbeat failed: ${result.error}`, color: result.ok ? 'success' : 'error' })
    await loadPaging()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    pinging.value = false
  }
}

async function removeChannel(c: AlertChannelDTO) {
  await $fetch(`/api/alert-channels/${c.id}`, { method: 'DELETE' }).catch((e) => toast.add({ title: errorMessage(e), color: 'error' }))
  await refreshChannels()
}
</script>

<template>
  <UDashboardPanel id="monitoring">
    <template #header>
      <AppNavbar title="Monitoring">
        <template #right>
          <UButton v-if="admin && tab === 'monitors'" icon="i-lucide-plus" aria-label="Add monitor" :ui="{ label: 'hidden sm:inline' }" label="Add monitor" @click="openCreate" />
          <UButton v-if="admin && tab === 'channels'" icon="i-lucide-plus" aria-label="Add channel" :ui="{ label: 'hidden sm:inline' }" label="Add channel" @click="openChannel" />
        </template>
      </AppNavbar>
      <UDashboardToolbar>
        <UTabs
          v-model="tab"
          :items="tabs"
          variant="link"
          :content="false"
        />
      </UDashboardToolbar>
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-5xl space-y-4">
        <template v-if="tab === 'monitors'">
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
        </template>

        <template v-else-if="tab === 'pages'">
          <PagingPageList />
        </template>

        <template v-else-if="tab === 'channels'">
          <p class="text-sm text-muted">
            Where alerts go when a monitor goes down or comes back, and, if you choose, when a ticket is Urgent or Emergency. Each monitor chooses its channels; each channel chooses its tickets.
          </p>
          <UAlert v-if="shownSecret" color="warning" variant="subtle" icon="i-lucide-key-round" title="Signing secret, shown once" :description="shownSecret" :close="true" @update:open="shownSecret = null" />
          <UEmpty v-if="!channels.length" icon="i-lucide-bell-ring" title="No alert channels yet" description="Add Slack, Mattermost, email, WhatsApp, ntfy, a webhook or any HTTP request." />
          <div v-for="c in channels" :key="c.id" class="flex flex-wrap items-center gap-3 rounded-lg border border-default p-3">
            <UIcon :name="CHANNEL_TYPES[c.type].icon" class="size-5 text-muted" />
            <div class="min-w-0 flex-1">
              <p class="font-medium text-highlighted">{{ c.name }} <span class="text-sm font-normal text-muted">· {{ CHANNEL_TYPES[c.type].label }} · {{ c.target }}</span></p>
              <p v-if="c.lastError" class="text-sm text-error">Last attempt failed: {{ c.lastError }}</p>
              <p v-else-if="c.lastSentAt" class="text-xs text-muted">Last sent <NuxtTime :datetime="c.lastSentAt" relative /></p>
              <p v-if="!admin" class="text-xs text-muted">
                Tickets: {{ channelTicketRuleMeta[c.tickets].label.toLowerCase() }}<template v-if="c.tickets !== 'off'"> · {{ channelContentLevelMeta[c.contentLevel].label }} content</template>
              </p>
            </div>
            <div v-if="admin" class="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <USelect
                :model-value="c.tickets"
                :items="ticketRuleItems"
                size="sm"
                class="w-56"
                :aria-label="`Tickets ${c.name} gets`"
                @update:model-value="(v) => updateChannel(c, { tickets: v as ChannelTicketRule })"
              />
              <USelect
                v-if="c.tickets !== 'off'"
                :model-value="c.contentLevel"
                :items="contentLevelItems"
                size="sm"
                class="w-32"
                :aria-label="`How much of a ticket ${c.name} gets`"
                @update:model-value="(v) => updateChannel(c, { contentLevel: v as ChannelContentLevel })"
              />
            </div>
            <template v-if="admin">
              <UDropdownMenu :items="testItems(c)">
                <UButton size="sm" color="neutral" variant="outline" label="Send test" trailing-icon="i-lucide-chevron-down" :loading="testing === c.id" />
              </UDropdownMenu>
              <USwitch :model-value="c.enabled" :aria-label="`${c.name} on`" @update:model-value="(v: boolean) => updateChannel(c, { enabled: v })" />
              <UButton size="sm" color="error" variant="ghost" icon="i-lucide-trash-2" :aria-label="`Delete ${c.name}`" @click="removeChannel(c)" />
            </template>
          </div>
        </template>

        <template v-else-if="tab === 'paging' && admin">
          <p v-if="!paging" class="text-sm text-muted">Loading…</p>
          <template v-else>
            <section class="space-y-4 rounded-lg border border-default p-4">
              <div>
                <h2 class="font-medium text-highlighted">Urgent tickets from people outside the team</h2>
                <p class="text-sm text-muted">
                  Choose which tickets page a channel under <strong>Alert channels</strong>. The team raising urgency always pages. Customers choose urgency themselves, so their pages are limited. Past a limit, the
                  ticket waits in Tenzi and each channel gets one summary an hour.
                </p>
              </div>
              <UCheckbox v-model="caps.guestTickets" label="Page for guests’ urgent tickets" description="Guests have no account, so anyone can open one. Off: their tickets reach the team in the app only." />
              <div class="grid gap-4 sm:grid-cols-3">
                <UFormField label="Per customer, an hour" help="A guest counts by network address"><UInputNumber v-model="caps.customerPerHour" :min="0" :max="100" class="w-full" /></UFormField>
                <UFormField label="Per customer, a day"><UInputNumber v-model="caps.customerPerDay" :min="0" :max="1000" class="w-full" /></UFormField>
                <UFormField label="All customers, an hour"><UInputNumber v-model="caps.customersPerHour" :min="0" :max="1000" class="w-full" /></UFormField>
              </div>
              <p class="text-xs text-muted">
                Each ticket pages once per level: raising it from Urgent to Emergency pages again, lowering it never does. Each channel takes at most {{ CHANNEL_PAGE_LIMIT }} ticket pages in
                {{ CHANNEL_WINDOW_MS / 60_000 }} minutes, then one summary.
              </p>
              <UButton label="Save" :loading="pagingSaving" @click="saveCaps" />
            </section>

            <section class="space-y-4 rounded-lg border border-default p-4">
              <div>
                <h2 class="font-medium text-highlighted">Heartbeat</h2>
                <p class="text-sm text-muted">
                  Tenzi can’t alert you when Tenzi itself is down. Give it a heartbeat or push URL from Healthchecks.io, Better Stack or Uptime Kuma: Tenzi calls it every minute after its checks
                  run, and that service alerts you when the calls stop.
                </p>
              </div>
              <p v-if="paging.heartbeat" class="text-sm">
                Calling <strong>{{ paging.heartbeat.host }}</strong> ({{ paging.heartbeat.method }}).
                <template v-if="paging.heartbeatStatus">
                  <span v-if="paging.heartbeatStatus.ok" class="text-success">Last call answered <NuxtTime :datetime="paging.heartbeatStatus.at" relative />.</span>
                  <span v-else class="text-error">Last call failed <NuxtTime :datetime="paging.heartbeatStatus.at" relative />: {{ paging.heartbeatStatus.error }}</span>
                </template>
                <span v-else class="text-muted">Not called yet.</span>
              </p>
              <div class="grid gap-4 sm:grid-cols-[1fr_8rem]">
                <UFormField label="Heartbeat URL" :hint="paging.heartbeat ? 'Stored — leave empty to keep' : undefined">
                  <UInput v-model="heartbeatDraft.url" type="url" autocomplete="off" placeholder="https://hc-ping.com/…" class="w-full" />
                </UFormField>
                <UFormField label="Method"><USelect v-model="heartbeatDraft.method" :items="['GET', 'POST']" class="w-full" /></UFormField>
              </div>
              <div class="flex flex-wrap gap-2">
                <UButton label="Save" :loading="pagingSaving" :disabled="!paging.heartbeat && !heartbeatDraft.url.trim()" @click="saveHeartbeat" />
                <UButton v-if="paging.heartbeat" label="Call it now" color="neutral" variant="outline" :loading="pinging" @click="pingNow" />
                <UButton v-if="paging.heartbeat" label="Remove" color="error" variant="ghost" @click="removeHeartbeat" />
              </div>
            </section>

            <PagingAdminSettings />
          </template>
        </template>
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
                :description="`${channels.length ? 'Choose a channel that’s on' : 'Add an alert channel first, under Alert channels'}, so an outage reaches a shared place. Without one, only the in-app notification and people’s own pages (Account > Paging) go out.`"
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

      <!-- Channel editor -->
      <UModal v-model:open="channelOpen" title="Add alert channel">
        <template #body>
          <form id="channel-form" class="space-y-4" @submit.prevent="saveChannel">
            <UFormField label="Name" required><UInput v-model="channelDraft.name" placeholder="On-call Slack" required class="w-full" /></UFormField>
            <UFormField label="Type">
              <USelect v-model="channelDraft.type" :items="typeItems" class="w-full" @update:model-value="channelDraft.values = {}" />
            </UFormField>
            <UFormField v-for="f in CHANNEL_TYPES[channelDraft.type].fields" :key="`${channelDraft.type}-${f.key}`" :label="f.label" :hint="f.optional ? 'Optional' : undefined">
              <UTextarea v-if="f.textarea" v-model="channelDraft.values[f.key]" :rows="3" :placeholder="f.placeholder" class="w-full font-mono text-xs" />
              <UInput v-else v-model="channelDraft.values[f.key]" :type="f.secret ? 'password' : 'text'" autocomplete="off" :placeholder="f.placeholder" :required="!f.optional" class="w-full" />
            </UFormField>
            <p v-if="channelDraft.type === 'http'" class="text-xs text-muted">
              Placeholders: <code v-pre>{{monitor}} {{status}} {{kind}} {{error}} {{url}} {{since}} {{downFor}} {{message}} {{link}}</code>, and for tickets
              <code v-pre>{{ticket}} {{urgency}} {{title}} {{reporter}} {{excerpt}}</code>. With a JSON content type, values are escaped for JSON; in the URL, they’re URL-encoded.
            </p>
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Tickets" help="Also page this channel for these tickets"><USelect v-model="channelDraft.tickets" :items="ticketRuleItems" class="w-full" /></UFormField>
              <UFormField v-if="channelDraft.tickets !== 'off'" label="Content" :help="channelContentLevelMeta[channelDraft.contentLevel].description">
                <USelect v-model="channelDraft.contentLevel" :items="contentLevelItems" class="w-full" />
              </UFormField>
            </div>
            <p v-if="channelDraft.type === 'apprise'" class="text-xs text-muted">Run <a href="https://github.com/caronc/apprise-api" target="_blank" rel="noopener noreferrer" class="underline">Apprise API</a> to reach PagerDuty, Opsgenie, Pushover, Signal, Matrix, SMS and more.</p>
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="channelOpen = false" />
            <UButton type="submit" form="channel-form" label="Add channel" :loading="channelSaving" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
