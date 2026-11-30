<script setup lang="ts">
/** The headline status at the top of the public pages: from open public issues and, if any, monitored services. */
const props = defineProps<{ status: PublicOverview['status']; services?: PublicServiceDTO[] }>()
const down = computed(() => (props.services ?? []).filter((s) => s.state === 'down').length)
const degraded = computed(() => (props.services ?? []).filter((s) => s.state === 'degraded').length)
const tone = computed(() => {
  if (down.value) return { bar: 'bg-error', icon: 'i-lucide-circle-x', iconClass: 'text-error', title: down.value === 1 ? 'A service is down' : `${down.value} services are down`, text: 'The team has been alerted.' }
  if (props.status.urgent) return { bar: 'bg-warning', icon: 'i-lucide-triangle-alert', iconClass: 'text-warning', title: 'Urgent issue in progress', text: `${props.status.open} open issue${props.status.open === 1 ? '' : 's'}. Follow one to get updates.` }
  if (degraded.value) return { bar: 'bg-warning', icon: 'i-lucide-gauge', iconClass: 'text-warning', title: 'Some services are slow', text: 'Everything works, more slowly than usual.' }
  if (props.status.open) return { bar: 'bg-info', icon: 'i-lucide-info', iconClass: 'text-info', title: `${props.status.open} known issue${props.status.open === 1 ? '' : 's'}`, text: 'The team is working on them. Follow one to get updates.' }
  return { bar: 'bg-success', icon: 'i-lucide-circle-check', iconClass: 'text-success', title: 'All systems operational', text: 'No known issues right now.' }
})
</script>

<template>
  <div class="relative flex items-center gap-3 overflow-hidden rounded-[10px] border border-default bg-default py-4 pr-4 pl-5" role="status">
    <span class="absolute inset-y-0 left-0 w-1" :class="tone.bar" aria-hidden="true" />
    <UIcon :name="tone.icon" class="size-5 shrink-0" :class="tone.iconClass" />
    <div class="min-w-0 flex-1">
      <p class="text-[17px] font-semibold tracking-[-0.01em] text-highlighted">{{ tone.title }}</p>
      <p class="text-sm text-muted">{{ tone.text }}</p>
    </div>
  </div>
</template>
