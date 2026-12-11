<script setup lang="ts">
import { useDebounceFn } from '@vueuse/core'
/**
 * The team's home: a queue of what needs you now, what nobody has picked up, what waits on someone else, and what's
 * coming up, under one line of numbers. One request (/api/me/queue), kept fresh over realtime. J/K move, Enter opens.
 */
const { staff } = useAccess()
const { data, refresh } = await useFetch<QueueDTO>('/api/me/queue', {
  default: () => ({ sections: { needsYou: [], upForGrabs: [], waiting: [], comingUp: [] }, stats: { open: 0, pending: 0, unassignedChats: 0, unassignedTickets: 0, unreadChats: 0, servicesDown: [] } }),
})
const { data: overview } = usePublicOverview({ server: false })
const refreshSoon = useDebounceFn(() => refresh(), 600)
for (const type of ['ticket.created', 'ticket.updated', 'ticket.deleted', 'conversation.updated', 'conversation.message', 'conversation.read', 'task.created', 'task.updated', 'notification'] as const) onRealtime(type, refreshSoon)
onRealtimeResync(refreshSoon)

const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
const tiles = computed(() => {
  const s = data.value.stats
  const reply = overview.value.reply.minutes
  return [
    { label: 'Open tickets', value: String(s.open), to: '/tickets?status=Open', dot: 'bg-sky-500' },
    { label: 'Pending', value: String(s.pending), to: '/tickets?status=Pending', dot: 'bg-amber-500' },
    { label: 'Unassigned chats', value: String(s.unassignedChats), to: '/conversations?view=unassigned', dot: 'bg-orange-500' },
    { label: 'Unread chats', value: String(s.unreadChats), to: '/conversations?view=open', dot: 'bg-primary' },
    { label: 'Median first reply', value: reply === null ? '—' : reply < 1 ? '<1 min' : `${reply} min`, to: '/conversations', dot: 'bg-emerald-500' },
  ]
})

interface Section {
  key: string
  title: string
  icon: string
  empty: string
  items: QueueItem[]
  /** When only some are shown. */
  total?: number
  more?: { label: string; to: string } | null
}
const left = computed<Section[]>(() => [
  { key: 'needsYou', title: 'Needs you', icon: 'i-lucide-inbox', empty: 'Nothing is waiting on you. Nice.', items: data.value.sections.needsYou },
  { key: 'waiting', title: 'Waiting on others', icon: 'i-lucide-hourglass', empty: 'Nothing is waiting on anyone else.', items: data.value.sections.waiting, more: { label: 'View all', to: '/tickets?assignee=me&status=Pending' } },
])
const right = computed<Section[]>(() => [
  ...(staff.value
    ? [{ key: 'upForGrabs', title: 'Up for grabs', icon: 'i-lucide-hand', empty: 'Everything has someone on it.', items: data.value.sections.upForGrabs.slice(0, 8), total: data.value.stats.unassignedTickets + data.value.stats.unassignedChats, more: { label: 'View all', to: '/tickets?assignee=none&status=Open' } }]
    : []),
  { key: 'comingUp', title: 'Coming up', icon: 'i-lucide-calendar-clock', empty: 'No other tasks on your plate.', items: data.value.sections.comingUp, more: { label: 'My tasks', to: '/my-tasks' } },
])
const flat = computed(() => [...left.value, ...right.value].flatMap((s) => s.items))

const KIND = {
  ticket: { icon: 'i-lucide-life-buoy', label: 'Ticket', tint: 'bg-sky-500/10 text-sky-600 dark:text-sky-400' },
  chat: { icon: 'i-lucide-messages-square', label: 'Chat', tint: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  task: { icon: 'i-lucide-square-check-big', label: 'Task', tint: 'bg-violet-500/10 text-violet-600 dark:text-violet-400' },
  mention: { icon: 'i-lucide-at-sign', label: 'Mention', tint: 'bg-amber-500/12 text-amber-600 dark:text-amber-400' },
} as const

// Keyboard: J/K (or arrows) move through the queue, Enter opens.
const focused = ref(-1)
const rows = useTemplateRef<HTMLElement[]>('rows')
function move(by: number) {
  if (!flat.value.length) return
  focused.value = Math.max(0, Math.min(flat.value.length - 1, focused.value + by))
  rows.value?.[focused.value]?.focus()
}
defineShortcuts({ j: () => move(1), k: () => move(-1), arrowdown: () => move(1), arrowup: () => move(-1) })
const indexOf = (item: QueueItem) => flat.value.indexOf(item)
</script>

<template>
  <UDashboardPanel id="dashboard">
    <template #header>
      <AppNavbar title="Home">
        <template #right>
          <UButton to="/tickets/new" icon="i-lucide-plus" label="New ticket" aria-label="New ticket" class="max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center" :ui="{ label: 'hidden min-[360px]:inline' }" />
        </template>
      </AppNavbar>
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-6xl space-y-6">
        <p class="text-sm text-muted">{{ today }}</p>

        <UAlert
          v-if="data.stats.servicesDown.length"
          color="error"
          variant="subtle"
          icon="i-lucide-circle-x"
          :title="data.stats.servicesDown.length === 1 ? `${data.stats.servicesDown[0]} is down` : `${data.stats.servicesDown.length} services are down`"
          :actions="[{ label: 'Monitoring', to: '/monitoring', color: 'error', variant: 'outline' }]"
        />

        <!-- Stat tiles -->
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
          <NuxtLink
            v-for="t in tiles"
            :key="t.label"
            :to="t.to"
            class="rounded-[10px] border border-default bg-default px-4 py-3 transition hover:border-accented hover:bg-muted"
          >
            <span class="flex items-center gap-2 text-xs text-muted"><span class="size-2 rounded-full" :class="t.dot" />{{ t.label }}</span>
            <span class="mt-1 block text-2xl font-semibold tracking-[-0.02em] text-highlighted tabular-nums">{{ t.value }}</span>
          </NuxtLink>
        </div>

        <!-- Sections -->
        <div class="grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
          <div v-for="(column, ci) in [left, right]" :key="ci" class="space-y-6">
            <section
              v-for="s in column"
              :key="s.key"
              class="overflow-hidden rounded-[10px] border border-default bg-default"
              :aria-labelledby="`q-${s.key}`"
            >
              <header class="flex items-center gap-2 border-b border-default px-4 py-3">
                <UIcon :name="s.icon" class="size-4 text-muted" />
                <h2 :id="`q-${s.key}`" class="text-sm font-semibold text-highlighted">{{ s.title }}</h2>
                <span v-if="s.items.length" class="rounded-full bg-elevated px-2 text-xs leading-5 font-medium text-muted tabular-nums">{{ s.total ?? s.items.length }}</span>
                <NuxtLink v-if="s.more" :to="s.more.to" class="ml-auto inline-flex items-center gap-1 text-xs text-muted hover:text-highlighted">
                  {{ s.more.label }} <UIcon name="i-lucide-arrow-right" class="size-3.5" />
                </NuxtLink>
              </header>

              <p v-if="!s.items.length" class="flex items-center gap-2 px-4 py-6 text-sm text-dimmed">
                <UIcon name="i-lucide-check" class="size-4" /> {{ s.empty }}
              </p>
              <ul v-else class="divide-y divide-default">
                <li v-for="item in s.items" :key="item.key">
                  <NuxtLink
                    ref="rows"
                    :to="item.to"
                    class="group relative flex items-center gap-3 px-4 py-2.5 outline-none hover:bg-muted focus-visible:bg-muted"
                    @focus="focused = indexOf(item)"
                  >
                    <span v-if="item.urgent" class="absolute inset-y-1.5 left-0 w-0.5 rounded-r bg-error" aria-label="Urgent" />
                    <span class="grid size-8 shrink-0 place-items-center rounded-lg" :class="KIND[item.kind].tint">
                      <UIcon :name="KIND[item.kind].icon" class="size-4" :aria-label="KIND[item.kind].label" />
                    </span>
                    <span class="min-w-0 flex-1">
                      <span class="flex items-center gap-2">
                        <span class="truncate text-sm font-medium text-highlighted">{{ item.title }}</span>
                        <span v-if="item.unread" class="shrink-0 rounded-full bg-primary px-1.5 text-[11px] leading-4 font-medium text-inverted">{{ item.unread }}</span>
                      </span>
                      <span class="flex items-center gap-1.5 text-xs text-muted">
                        <span v-if="item.ref" class="font-mono text-dimmed">{{ item.ref }}</span>
                        <span v-if="item.ref && item.meta" aria-hidden="true">·</span>
                        <span class="truncate">{{ item.meta }}</span>
                      </span>
                    </span>
                    <TicketStatusBadge v-if="item.status" :status="item.status" size="sm" class="hidden sm:inline-flex" />
                    <span class="hidden w-16 shrink-0 text-right text-xs text-dimmed tabular-nums sm:block"><NuxtTime :datetime="item.at" relative /></span>
                  </NuxtLink>
                </li>
              </ul>
            </section>
          </div>
        </div>

        <p class="hidden text-xs text-dimmed sm:block"><UKbd value="J" /> <UKbd value="K" /> to move, <UKbd value="enter" /> to open</p>
      </div>
    </template>
  </UDashboardPanel>
</template>
