<script setup lang="ts">
/** Services on the public status page: current state and 90 days of uptime (rfcs/0003-uptime-monitoring.md). */
const props = defineProps<{ services: PublicServiceDTO[] }>()

const STATE = {
  up: { label: 'Operational', text: 'text-success', pill: 'bg-success/10 text-success' },
  degraded: { label: 'Degraded', text: 'text-warning', pill: 'bg-warning/10 text-warning' },
  down: { label: 'Down', text: 'text-error', pill: 'bg-error/10 text-error' },
  pending: { label: 'Checking', text: 'text-muted', pill: 'bg-elevated text-muted' },
} as const
const groups = computed(() => {
  const map = new Map<string, PublicServiceDTO[]>()
  for (const s of props.services) map.set(s.group ?? '', [...(map.get(s.group ?? '') ?? []), s])
  return [...map]
})
function barClass(d: MonitorDayDTO) {
  if (d.uptime === null) return 'bg-accented'
  if (d.uptime >= 0.999) return 'bg-green-600 dark:bg-green-500'
  if (d.uptime >= 0.95) return 'bg-amber-500'
  return 'bg-red-600 dark:bg-red-500'
}
function barTitle(d: MonitorDayDTO) {
  const day = new Date(`${d.day}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
  if (d.uptime === null) return `${day}: no data`
  return `${day}: ${(d.uptime * 100).toFixed(2)}% up${d.downMinutes ? `, down ${d.downMinutes} min` : ''}`
}
const percent = (u: number | null) => (u === null ? '—' : `${(Math.floor(u * 10000) / 100).toFixed(2)}%`)
const incidents = (s: PublicServiceDTO) => s.days.filter((d) => d.downMinutes > 0).length
</script>

<template>
  <section v-if="services.length" class="space-y-3" aria-labelledby="services-heading">
    <div class="flex items-baseline justify-between gap-3">
      <h2 id="services-heading" class="title-section">Services</h2>
      <span class="text-xs text-dimmed">Last 90 days</span>
    </div>
    <div class="overflow-hidden rounded-[10px] border border-default bg-default">
      <template v-for="([group, list], gi) in groups" :key="group">
        <p v-if="group" class="border-b border-default bg-muted px-4 py-2 text-xs font-medium text-muted" :class="gi ? 'border-t' : ''">{{ group }}</p>
        <div v-for="(s, i) in list" :key="s.id" class="px-4 py-4" :class="i ? 'border-t border-default' : ''">
          <div class="flex items-center gap-3">
            <span class="min-w-0 flex-1 truncate font-medium text-highlighted">{{ s.name }}</span>
            <span class="hidden font-mono text-xs text-muted sm:inline">{{ percent(s.uptime90d) }}</span>
            <span class="status-pill" :class="STATE[s.state].pill">{{ STATE[s.state].label }}</span>
          </div>
          <div class="mt-3 flex h-7 items-stretch gap-[2px]" aria-hidden="true">
            <span
              v-for="(d, index) in s.days"
              :key="d.day"
              class="flex-1 rounded-[1.5px] transition-opacity hover:opacity-70"
              :class="[barClass(d), index < s.days.length - 30 && 'max-sm:hidden']"
              :title="barTitle(d)"
            />
          </div>
          <p class="sr-only">{{ s.name }}: {{ percent(s.uptime90d) }} uptime over 90 days, {{ incidents(s) }} day{{ incidents(s) === 1 ? '' : 's' }} with downtime.</p>
          <div class="mt-1.5 flex justify-between text-[11px] text-dimmed" aria-hidden="true">
            <span class="max-sm:hidden">90 days ago</span>
            <span class="sm:hidden">30 days ago</span>
            <span class="sm:hidden">{{ percent(s.uptime90d) }}</span>
            <span>Today</span>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>
