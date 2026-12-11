<script setup lang="ts">
/**
 * PROTOTYPE of Home as agreed in design/ux/decisions.md (package 3), after the review:
 *  1. one compact alert for open, unacknowledged pages (services down folded into it);
 *  2. Needs you and Unassigned side by side (stacked on phones), each with real links to the full lists;
 *  3. admins: a one-line setup row below the work (it leads only on an empty first-run Home);
 *  4. Coming up (due within 7 days) and Waiting on others, collapsed.
 * Team load and workspace health are left out (health lives in Settings). The numbers line is links.
 * ?state=loading|empty|error shows the other states: one retry per failed request, no stale numbers.
 */
import { useMediaQuery } from '@vueuse/core'
import { comingUp, needsYou, setupSteps, upForGrabs, useDesignRole, waiting } from './mock'
import DesignShell from './Shell.vue'
import QueueSection from './QueueSection.vue'

const { role, internal, staff, admin } = useDesignRole()
const route = useRoute()
const state = computed(() =>
  route.query.state === 'loading' || route.query.state === 'empty' || route.query.state === 'error'
    ? route.query.state
    : 'ready',
)
const listState = computed(() => (state.value === 'loading' ? 'loading' : 'ready'))
const rowsOr = <T,>(rows: T[]) => (state.value === 'empty' ? [] : rows)

const filter = ref<'all' | 'chat' | 'ticket' | 'task' | 'mention'>('all')
const mine = computed(() => (role.value === 'viewer' ? needsYou.filter((r) => r.kind === 'mention') : needsYou))
const filtered = computed(() =>
  filter.value === 'all' ? mine.value : mine.value.filter((r) => r.kind === filter.value),
)
const filterItems = computed(() => [
  { label: 'All', value: 'all' },
  ...(['chat', 'ticket', 'task', 'mention'] as const).map((k) => ({
    label: `${{ chat: 'Chats', ticket: 'Tickets', task: 'Tasks', mention: 'Mentions' }[k]} ${mine.value.filter((r) => r.kind === k).length}`,
    value: k,
  })),
])
const unassignedChats = computed(() => upForGrabs.filter((r) => r.kind === 'chat'))
const unassignedTickets = computed(() => upForGrabs.filter((r) => r.kind === 'ticket'))
const done = setupSteps.filter((s) => s.done).length
const next = setupSteps.find((s) => !s.done)!
const showSetup = ref(true)
// Phones: a short excerpt of each queue, so Unassigned is on the first screens too.
const wide = useMediaQuery('(min-width: 640px)')
const excerpt = computed(() => (wide.value ? undefined : 3))
const numbers = [
  { value: '12', label: 'open tickets' },
  { value: '2', label: 'unassigned chats' },
  { value: '2', label: 'unassigned tickets' },
]
</script>

<template>
  <DesignShell title="Home">
    <template #actions>
      <UButton
        v-if="internal"
        icon="i-lucide-plus"
        label="New ticket"
        :ui="{ label: 'hidden sm:inline' }"
        aria-label="New ticket"
      />
      <UButton
        v-else
        icon="i-lucide-square-pen"
        label="Report an issue"
        :ui="{ label: 'hidden sm:inline' }"
        aria-label="Report an issue"
      />
    </template>

    <div v-if="internal" class="mx-auto w-full max-w-6xl space-y-5">
      <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight text-highlighted">Good morning, Jane</h1>
          <p class="text-sm text-muted">Friday, December 11</p>
        </div>
        <!-- Numbers are links to the filtered lists; hidden while loading or after an error, never stale. -->
        <p v-if="state === 'ready'" class="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          <a
            v-for="n in numbers"
            :key="n.label"
            href="#"
            class="rounded hover:text-highlighted hover:underline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <b class="text-highlighted tabular-nums">{{ n.value }}</b> {{ n.label }}
          </a>
        </p>
      </div>

      <UAlert
        v-if="state === 'error'"
        color="error"
        variant="subtle"
        icon="i-lucide-cloud-off"
        title="Couldn't load your work"
        description="Check your connection, then try again."
        :actions="[{ label: 'Try again', icon: 'i-lucide-rotate-cw', color: 'neutral', variant: 'outline' }]"
      />

      <!-- Admins on an empty, brand-new workspace: setup leads. -->
      <section v-if="admin && state === 'empty'" class="rounded-[10px] border border-default bg-default p-4">
        <h2 class="text-sm font-semibold text-highlighted">Set up Acme Support</h2>
        <p class="text-xs text-muted">{{ done }} of {{ setupSteps.length }} done. Optional steps can wait.</p>
        <ul class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="s in setupSteps"
            :key="s.title"
            class="flex items-start gap-2.5 rounded-lg p-2"
            :class="s.done ? 'text-dimmed' : 'bg-muted'"
          >
            <UIcon
              :name="s.done ? 'i-lucide-circle-check' : 'i-lucide-circle'"
              class="mt-0.5 size-4 shrink-0"
              :class="s.done ? 'text-success' : 'text-dimmed'"
            />
            <span class="min-w-0">
              <span class="block text-sm font-medium" :class="s.done ? 'line-through' : 'text-highlighted'">{{
                s.title
              }}</span>
              <span class="block text-xs text-muted">{{ s.text }}</span>
            </span>
          </li>
        </ul>
      </section>

      <template v-if="state !== 'error'">
        <!-- 1. Open pages nobody has acknowledged: one compact alert; a monitor that is down rides along. -->
        <UAlert
          v-if="state === 'ready'"
          color="error"
          variant="subtle"
          icon="i-lucide-siren"
          title="Checkout failing for card payments: nobody has acknowledged"
          description="Page from the urgent ticket #ZREXCZ4J, 4 min ago, to the on-call team. Also: API is down (monitor, 7 min)."
          :orientation="wide ? 'horizontal' : 'vertical'"
          :actions="
            staff
              ? [
                  { label: 'Acknowledge', color: 'error' },
                  { label: 'Open Paging', color: 'error', variant: 'ghost' },
                ]
              : [{ label: 'Open Paging', color: 'neutral', variant: 'outline' }]
          "
          :ui="{ actions: 'max-sm:flex-wrap' }"
        />

        <!-- 2. Needs you and Unassigned, side by side on wide screens. -->
        <div class="grid gap-5 lg:grid-cols-2">
          <QueueSection
            :title="role === 'viewer' ? 'Mentions' : 'Needs you'"
            icon="i-lucide-inbox"
            :rows="rowsOr(filtered)"
            :state="listState"
            :limit="excerpt"
            empty="Nothing is waiting on you."
            :empty-action="staff ? 'See unassigned tickets' : undefined"
          >
            <template v-if="role !== 'viewer' && state === 'ready'" #header>
              <UTabs
                v-model="filter"
                :items="filterItems"
                :content="false"
                size="xs"
                variant="link"
                :ui="{ indicator: 'transition-none' }"
                class="ml-auto hidden xl:flex"
              />
            </template>
          </QueueSection>
          <div class="min-w-0 space-y-5">
            <QueueSection
              title="Unassigned chats"
              icon="i-lucide-messages-square"
              :rows="rowsOr(unassignedChats)"
              :state="listState"
              :limit="excerpt"
              empty="Every chat has someone on it."
              more="All unassigned chats"
              :take="staff"
            />
            <QueueSection
              title="Unassigned tickets"
              icon="i-lucide-life-buoy"
              :rows="rowsOr(unassignedTickets)"
              :state="listState"
              :limit="excerpt"
              empty="Every open ticket has someone on it."
              more="All unassigned tickets"
              :take="staff"
            />
          </div>
        </div>

        <!-- 3. Admins: setup, one line, below the work; hideable. -->
        <div
          v-if="admin && showSetup && state === 'ready'"
          class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] border border-dashed border-default px-4 py-2.5 text-sm"
        >
          <UIcon name="i-lucide-list-checks" class="size-4 text-muted" />
          <span class="text-highlighted">Setup: {{ done }} of {{ setupSteps.length }} done</span>
          <span class="text-muted">Next: {{ next.title.toLowerCase() }}</span>
          <UButton
            :label="next.title"
            size="xs"
            color="neutral"
            variant="outline"
            trailing-icon="i-lucide-arrow-right"
            class="max-sm:min-h-11"
          />
          <UButton
            label="Hide"
            size="xs"
            color="neutral"
            variant="ghost"
            class="ml-auto max-sm:min-h-11"
            @click="showSetup = false"
          />
        </div>

        <!-- 4. The rest. -->
        <div class="grid gap-5 lg:grid-cols-2">
          <QueueSection
            title="Coming up this week"
            icon="i-lucide-calendar-clock"
            :rows="rowsOr(comingUp)"
            :state="listState"
            empty="Nothing due in the next 7 days."
            more="My tasks"
          />
          <QueueSection
            v-if="staff"
            title="Waiting on others"
            icon="i-lucide-hourglass"
            :rows="rowsOr(waiting)"
            :state="listState"
            empty="Nothing is waiting on anyone else."
            collapsed
          />
        </div>
      </template>
      <p class="hidden text-xs text-dimmed sm:block">
        <UKbd value="J" /> <UKbd value="K" /> to move, <UKbd value="Enter" /> to open<template v-if="staff"
          >, <UKbd value="A" /> to take</template
        >
      </p>
    </div>

    <!-- People outside the team: today's HomeCustomer stays (recent tickets, chats, public issues); names change only. -->
    <div v-else class="mx-auto w-full max-w-5xl space-y-6">
      <h1 class="text-2xl font-semibold tracking-tight text-highlighted">Good morning, Amina</h1>
      <div class="grid gap-4 sm:grid-cols-3">
        <UCard
          v-for="c in [
            { t: 'Report an issue', i: 'i-lucide-square-pen' },
            { t: 'Chat with support', i: 'i-lucide-messages-square' },
            { t: 'Status', i: 'i-lucide-activity' },
          ]"
          :key="c.t"
        >
          <UIcon :name="c.i" class="size-5 text-muted" />
          <p class="mt-3 font-semibold text-highlighted">{{ c.t }}</p>
        </UCard>
      </div>
      <UCard
        ><p class="text-sm text-muted">
          Your tickets · Your chats · Latest public issues: unchanged from today's Home.
        </p></UCard
      >
    </div>
  </DesignShell>
</template>
