<script setup lang="ts">
import { z } from 'zod'
import type { TableColumn } from '@nuxt/ui'

/** Settings → Audit log: who changed people, security, settings, apps and monitoring, and every sign-in. See docs/admin/audit-log.md. */
definePageMeta({ middleware: ['auth', 'admin'] })

interface AuditEntry {
  id: string
  at: string
  actor: { type: AuditActorType; id: string | null; name: string | null }
  action: string
  label: string
  area: AuditArea | null
  target: { type: string; id: string | null; name: string | null } | null
  data: AuditData
  ip: string | null
  userAgent: string | null
}
interface AuditPage {
  items: AuditEntry[]
  total: number
  page: number
  pageSize: number
  actors: { id: string; name: string | null; type: string | null }[]
}

const route = useRoute()
const router = useRouter()

// The URL holds the filters, so a filtered view can be shared with another admin.
const filtersSchema = z.object({
  actor: z.string().max(64).optional().catch(undefined),
  area: z.enum(AUDIT_AREAS).optional().catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  page: z.coerce.number().int().min(1).catch(1).default(1),
})
const filters = computed(() => filtersSchema.parse(route.query))

function setFilters(patch: Partial<z.input<typeof filtersSchema>>) {
  const next = { ...filters.value, page: 1, ...patch }
  const query: Record<string, string> = {}
  for (const [key, value] of Object.entries(next)) {
    if (value === undefined || value === '' || (key === 'page' && value === 1)) continue
    query[key] = String(value)
  }
  router.replace({ query })
}

/** The chosen days are local days: send their start and end as exact times. */
const apiQuery = computed(() => ({
  actor: filters.value.actor,
  area: filters.value.area,
  from: filters.value.from ? new Date(`${filters.value.from}T00:00:00`).toISOString() : undefined,
  to: filters.value.to ? new Date(`${filters.value.to}T23:59:59.999`).toISOString() : undefined,
  page: filters.value.page,
}))

const { data, status } = await useFetch<AuditPage>('/api/settings/audit', {
  query: apiQuery,
  default: () => ({ items: [], total: 0, page: 1, pageSize: 50, actors: [] }),
})

const sitePaths = useSitePaths()
const exportUrl = computed(() => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(apiQuery.value)) if (value !== undefined && key !== 'page') params.set(key, String(value))
  const query = params.toString()
  // An external link (a file download), so the base path isn't added for us.
  return sitePaths.path(`/api/settings/audit/export${query ? `?${query}` : ''}`)
})

const actorItems = computed(() => [
  { label: 'Anyone', value: 'all', icon: 'i-lucide-users' },
  ...data.value.actors.map((a) => ({ label: a.name ?? a.id, value: a.id, icon: a.type === 'app' ? 'i-lucide-blocks' : a.type === 'automation' ? 'i-lucide-workflow' : 'i-lucide-user' })),
])
const actorFilter = computed({
  get: () => filters.value.actor ?? 'all',
  set: (value: string) => setFilters({ actor: value === 'all' ? undefined : value }),
})
const areaItems = [
  { label: 'All areas', value: 'all', icon: 'i-lucide-layers' },
  ...AUDIT_AREAS.map((area) => ({ label: auditAreaMeta[area].label, value: area, icon: auditAreaMeta[area].icon })),
]
const areaFilter = computed({
  get: () => filters.value.area ?? 'all',
  set: (value: string) => setFilters({ area: AUDIT_AREAS.find((a) => a === value) }),
})
const hasFilters = computed(() => !!(filters.value.actor || filters.value.area || filters.value.from || filters.value.to))

function actorLabel(entry: AuditEntry) {
  if (entry.actor.name) return entry.actor.name
  if (entry.actor.type === 'system') return 'Ticketer'
  if (entry.actor.type === 'person' && !entry.actor.id) return 'Someone not signed in'
  return entry.actor.id ?? 'Unknown'
}

function show(value: unknown) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}

/** Extra details besides the changed fields, e.g. the sign-in method or the scopes of a token. */
function details(entry: AuditEntry) {
  return Object.entries(entry.data).filter(([key]) => key !== 'changed' && key !== 'before' && key !== 'after')
}

const expanded = ref<Record<string, boolean>>({})
const desktopOnly = { class: { th: 'hidden md:table-cell', td: 'hidden md:table-cell' } }
const columns: TableColumn<AuditEntry>[] = [
  { accessorKey: 'at', header: 'Time' },
  { id: 'actor', header: 'Who' },
  { accessorKey: 'label', header: 'Action' },
  { id: 'target', header: 'Target', meta: desktopOnly },
  { id: 'expand', header: () => h('span', { class: 'sr-only' }, 'Details') },
]
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-lg font-semibold text-highlighted">Audit log</h1>
      <p class="max-w-2xl text-sm text-muted">
        Who changed people, security settings, instance settings, apps and monitoring, and every sign-in. Secrets are never stored: when one changes, only the
        name of the field is recorded. Entries are kept for a year.
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <USelect v-model="actorFilter" :items="actorItems" class="w-48" aria-label="Who" />
      <USelect v-model="areaFilter" :items="areaItems" class="w-52" aria-label="Area" />
      <UInput type="date" :model-value="filters.from ?? ''" aria-label="From" class="w-40" @update:model-value="(v) => setFilters({ from: String(v) || undefined })" />
      <span class="text-sm text-muted">to</span>
      <UInput type="date" :model-value="filters.to ?? ''" aria-label="To" class="w-40" @update:model-value="(v) => setFilters({ to: String(v) || undefined })" />
      <UButton v-if="hasFilters" variant="ghost" color="neutral" icon="i-lucide-x" label="Clear" @click="router.replace({ query: {} })" />
      <UButton class="ml-auto" variant="outline" color="neutral" icon="i-lucide-download" label="Export CSV" :to="exportUrl" external download />
    </div>

    <UTable
      v-model:expanded="expanded"
      :data="data.items"
      :columns="columns"
      :loading="status === 'pending'"
      :get-row-id="(row: AuditEntry) => row.id"
      :ui="{ tr: 'cursor-pointer', td: 'py-2.5 align-top' }"
      @select="(_e, row) => row.toggleExpanded()"
    >
      <template #at-cell="{ row }">
        <span class="whitespace-nowrap text-sm text-muted">{{ formatDateTime(row.original.at) }}</span>
      </template>
      <template #actor-cell="{ row }">
        <span class="flex items-center gap-1.5">
          <UIcon
            :name="row.original.actor.type === 'app' ? 'i-lucide-blocks' : row.original.actor.type === 'automation' ? 'i-lucide-workflow' : row.original.actor.type === 'system' ? 'i-lucide-cog' : 'i-lucide-user'"
            class="size-4 shrink-0 text-dimmed"
          />
          <span class="text-highlighted">{{ actorLabel(row.original) }}</span>
        </span>
      </template>
      <template #label-cell="{ row }">
        <span class="flex items-center gap-1.5">
          <UIcon v-if="row.original.area" :name="auditAreaMeta[row.original.area].icon" class="size-4 shrink-0 text-dimmed" />
          <span :class="row.original.action === 'auth.sign_in_failed' ? 'text-warning' : ''">{{ row.original.label }}</span>
        </span>
      </template>
      <template #target-cell="{ row }">
        <span class="text-sm text-muted">{{ row.original.target?.name ?? row.original.target?.id ?? '' }}</span>
      </template>
      <template #expand-cell="{ row }">
        <UIcon name="i-lucide-chevron-down" class="size-4 text-dimmed transition" :class="row.getIsExpanded() ? 'rotate-180' : ''" />
      </template>
      <template #expanded="{ row }">
        <div class="space-y-3 text-sm">
          <dl class="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
            <dt class="text-muted">Action</dt>
            <dd class="font-mono text-xs">{{ row.original.action }}</dd>
            <template v-if="row.original.target">
              <dt class="text-muted">Target</dt>
              <dd>{{ row.original.target.name ?? '—' }} <span class="font-mono text-xs text-dimmed">{{ row.original.target.type }} {{ row.original.target.id }}</span></dd>
            </template>
            <template v-for="[key, value] in details(row.original)" :key="key">
              <dt class="text-muted">{{ key }}</dt>
              <dd class="break-all font-mono text-xs">{{ show(value) }}</dd>
            </template>
            <dt class="text-muted">IP address</dt>
            <dd class="font-mono text-xs">{{ row.original.ip ?? '—' }}</dd>
            <dt class="text-muted">Browser</dt>
            <dd class="break-all text-xs">{{ row.original.userAgent ?? '—' }}</dd>
          </dl>
          <table v-if="row.original.data.changed?.length" class="w-full text-left text-xs">
            <thead class="text-muted">
              <tr>
                <th class="py-1 pr-4 font-medium">Field</th>
                <th class="py-1 pr-4 font-medium">Before</th>
                <th class="py-1 font-medium">After</th>
              </tr>
            </thead>
            <tbody class="font-mono">
              <tr v-for="field in row.original.data.changed" :key="field" class="border-t border-default">
                <td class="py-1 pr-4">{{ field }}</td>
                <template v-if="row.original.data.before && field in row.original.data.before || row.original.data.after && field in row.original.data.after">
                  <td class="break-all py-1 pr-4">{{ show(row.original.data.before?.[field]) }}</td>
                  <td class="break-all py-1">{{ show(row.original.data.after?.[field]) }}</td>
                </template>
                <td v-else colspan="2" class="py-1 font-sans text-muted">Changed (value not recorded)</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
      <template #empty>
        <p class="py-6 text-center text-sm text-muted">{{ hasFilters ? 'Nothing matches these filters.' : 'Nothing recorded yet.' }}</p>
      </template>
    </UTable>

    <div class="flex items-center justify-between gap-4">
      <span class="text-sm text-muted">{{ data.total }} {{ data.total === 1 ? 'entry' : 'entries' }}</span>
      <UPagination v-if="data.total > data.pageSize" :page="filters.page" :total="data.total" :items-per-page="data.pageSize" @update:page="(p) => setFilters({ ...filters, page: p })" />
    </div>
  </div>
</template>
