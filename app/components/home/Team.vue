<script setup lang="ts">
import { useDebounceFn } from '@vueuse/core'
/**
 * The team's home: a queue of what needs you now, what nobody has picked up, what waits on someone else, and what's
 * coming up, under one line of numbers. One request (/api/me/queue), kept fresh over realtime. J/K move, Enter opens.
 */
const { staff } = useAccess()
const { data, refresh } = await useFetch<QueueDTO>('/api/me/queue', {
  default: () => ({ sections: { needsYou: [], upForGrabs: [], waiting: [], comingUp: [] }, stats: { open: 0, pending: 0, unassignedChats: 0, unreadChats: 0, servicesDown: [] } }),
})
const { data: overview } = usePublicOverview({ server: false })
const refreshSoon = useDebounceFn(() => refresh(), 600)
for (const type of ['ticket.created', 'ticket.updated', 'ticket.deleted', 'conversation.updated', 'conversation.message', 'conversation.read', 'task.created', 'task.updated', 'notification'] as const) onRealtime(type, refreshSoon)
onRealtimeResync(refreshSoon)

const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
const stats = computed(() => {
  const s = data.value.stats
  return [
    { label: 'open tickets', value: s.open, to: '/tickets?status=Open' },
    { label: 'pending', value: s.pending, to: '/tickets?status=Pending' },
    { label: 'unassigned chats', value: s.unassignedChats, to: '/conversations?view=unassigned' },
    { label: 'unread chats', value: s.unreadChats, to: '/conversations?view=open' },
  ]
})

const sections = computed(() => [
  { key: 'needsYou', title: 'Needs you', empty: 'Nothing is waiting on you.', items: data.value.sections.needsYou },
  ...(staff.value ? [{ key: 'upForGrabs', title: 'Up for grabs', empty: 'Everything has someone on it.', items: data.value.sections.upForGrabs.slice(0, 8), more: data.value.sections.upForGrabs.length > 8 ? { label: 'All unassigned tickets', to: '/tickets?assignee=none&status=Open' } : null }] : []),
  { key: 'waiting', title: 'Waiting on others', empty: '', items: data.value.sections.waiting },
  { key: 'comingUp', title: 'Coming up', empty: '', items: data.value.sections.comingUp },
])
const flat = computed(() => sections.value.flatMap((s) => s.items))

const KIND = {
  ticket: { icon: 'i-lucide-life-buoy', label: 'Ticket' },
  chat: { icon: 'i-lucide-messages-square', label: 'Chat' },
  task: { icon: 'i-lucide-square-check-big', label: 'Task' },
  mention: { icon: 'i-lucide-at-sign', label: 'Mention' },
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
          <UButton v-if="staff" to="/tickets/new" icon="i-lucide-plus" label="New ticket" class="hidden sm:inline-flex" />
        </template>
      </AppNavbar>
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-4xl">
        <p class="text-[13px] text-muted">{{ today }}</p>

        <!-- One line of numbers, each a link -->
        <p class="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-muted">
          <NuxtLink v-for="s in stats" :key="s.label" :to="s.to" class="hover:text-highlighted">
            <span class="font-semibold text-highlighted tabular-nums">{{ s.value }}</span> {{ s.label }}
          </NuxtLink>
          <span v-if="overview.reply.minutes !== null"><span class="font-semibold text-highlighted tabular-nums">{{ overview.reply.minutes < 1 ? 'under 1' : overview.reply.minutes }} min</span> median first reply</span>
          <NuxtLink v-if="data.stats.servicesDown.length" to="/monitoring" class="font-medium text-error hover:underline">
            {{ data.stats.servicesDown.length === 1 ? `${data.stats.servicesDown[0]} is down` : `${data.stats.servicesDown.length} services down` }}
          </NuxtLink>
        </p>

        <div class="mt-8 space-y-9">
          <section v-for="s in sections" v-show="s.items.length || s.empty" :key="s.key" :aria-labelledby="`q-${s.key}`">
            <h2 :id="`q-${s.key}`" class="mb-2 flex items-baseline gap-2 text-[13px] font-medium text-muted">
              {{ s.title }}
              <span v-if="s.items.length" class="font-mono text-xs text-dimmed">{{ s.items.length }}</span>
            </h2>
            <p v-if="!s.items.length" class="border-t border-default py-3 text-sm text-dimmed">{{ s.empty }}</p>
            <ul v-else class="border-t border-default">
              <li v-for="item in s.items" :key="item.key" class="border-b border-default">
                <NuxtLink
                  ref="rows"
                  :to="item.to"
                  class="group flex items-center gap-3 px-1 py-2.5 outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-primary/40"
                  @focus="focused = indexOf(item)"
                >
                  <UIcon :name="KIND[item.kind].icon" class="size-4 shrink-0 text-dimmed" :aria-label="KIND[item.kind].label" />
                  <span v-if="item.ref" class="ref-chip hidden shrink-0 sm:inline-flex">{{ item.ref }}</span>
                  <span class="min-w-0 flex-1">
                    <span class="flex items-center gap-2">
                      <span class="truncate text-sm font-medium text-highlighted">{{ item.title }}</span>
                      <span v-if="item.urgent" class="size-1.5 shrink-0 rounded-full bg-error" aria-label="Urgent" />
                      <span v-if="item.unread" class="shrink-0 rounded-full bg-primary px-1.5 text-[11px] leading-4 font-medium text-inverted">{{ item.unread }}</span>
                    </span>
                    <span v-if="item.meta" class="block truncate text-xs text-muted">{{ item.meta }}</span>
                  </span>
                  <TicketStatusBadge v-if="item.status" :status="item.status" size="sm" class="hidden sm:inline-flex" />
                  <span class="w-20 shrink-0 text-right text-xs text-dimmed tabular-nums"><NuxtTime :datetime="item.at" relative /></span>
                </NuxtLink>
              </li>
            </ul>
            <NuxtLink v-if="'more' in s && s.more" :to="s.more.to" class="mt-2 inline-flex items-center gap-1 text-[13px] text-muted hover:text-highlighted">
              {{ s.more.label }} <UIcon name="i-lucide-arrow-right" class="size-3.5" />
            </NuxtLink>
          </section>
        </div>

        <p class="mt-10 hidden text-xs text-dimmed sm:block">
          <UKbd value="J" /> <UKbd value="K" /> to move, <UKbd value="enter" /> to open
        </p>
      </div>
    </template>
  </UDashboardPanel>
</template>
