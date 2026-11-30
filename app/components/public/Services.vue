<script setup lang="ts">
/** Services on the public status page: current state and 90 days of uptime (rfcs/0003-uptime-monitoring.md). */
const props = defineProps<{ services: PublicServiceDTO[] }>()

const STATE = {
  up: { label: 'Operational', color: 'text-success', dot: 'bg-success' },
  degraded: { label: 'Degraded', color: 'text-warning', dot: 'bg-warning' },
  down: { label: 'Down', color: 'text-error', dot: 'bg-error' },
  pending: { label: 'Checking…', color: 'text-muted', dot: 'bg-accented' },
} as const
const groups = computed(() => {
  const map = new Map<string, PublicServiceDTO[]>()
  for (const s of props.services) map.set(s.group ?? '', [...(map.get(s.group ?? '') ?? []), s])
  return [...map]
})
function barClass(d: MonitorDayDTO) {
  if (d.uptime === null) return 'bg-accented/60'
  if (d.uptime >= 0.999) return 'bg-success'
  if (d.uptime >= 0.95) return 'bg-warning'
  return 'bg-error'
}
function barTitle(d: MonitorDayDTO) {
  if (d.uptime === null) return `${d.day}: no data`
  return `${d.day}: ${(d.uptime * 100).toFixed(2)}% up${d.downMinutes ? `, down ${d.downMinutes} min` : ''}`
}
const percent = (u: number | null) => (u === null ? '—' : `${(Math.floor(u * 10000) / 100).toFixed(2)}%`)
</script>

<template>
  <section v-if="services.length" class="space-y-3" aria-labelledby="services-heading">
    <h2 id="services-heading" class="text-lg font-semibold text-highlighted">Services</h2>
    <div class="divide-y divide-default overflow-hidden rounded-xl bg-default ring ring-default">
      <template v-for="[group, list] in groups" :key="group">
        <p v-if="group" class="bg-elevated/40 px-4 py-2 text-xs font-medium tracking-wide text-muted uppercase">{{ group }}</p>
        <div v-for="s in list" :key="s.id" class="space-y-2 px-4 py-3">
          <div class="flex items-center gap-3">
            <span class="size-2.5 shrink-0 rounded-full" :class="STATE[s.state].dot" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate font-medium text-highlighted">{{ s.name }}</span>
            <span class="text-sm" :class="STATE[s.state].color">{{ STATE[s.state].label }}</span>
          </div>
          <div class="flex h-7 items-stretch gap-px" role="img" :aria-label="`${s.name}: ${percent(s.uptime90d)} uptime over 90 days`">
            <span v-for="d in s.days" :key="d.day" class="flex-1 rounded-[1px]" :class="barClass(d)" :title="barTitle(d)" />
          </div>
          <div class="flex justify-between text-xs text-dimmed">
            <span>90 days ago</span>
            <span>{{ percent(s.uptime90d) }} uptime</span>
            <span>Today</span>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>
