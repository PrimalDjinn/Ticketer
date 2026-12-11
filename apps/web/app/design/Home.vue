<script setup lang="ts">
/**
 * PROTOTYPE of the proposed Home ("what needs me now"), design/ux/proposal.md § Home. Sections per role:
 *  - everyone on the team: alerts (pages to you, services down), then Needs you;
 *  - admins: a setup checklist until it's done, team load and workspace health;
 *  - staff: Up for grabs with "Take"; viewers read only;
 *  - external: their own home (unchanged apart from names).
 */
import { useMediaQuery } from '@vueuse/core'
import { alerts, comingUp, health, needsYou, setupSteps, teamLoad, upForGrabs, useDesignRole, waiting } from './mock'
import DesignShell from './Shell.vue'
import QueueSection from './QueueSection.vue'

const { role, internal, staff, admin } = useDesignRole()
const filter = ref<'all' | 'chat' | 'ticket' | 'task' | 'mention'>('all')
const filtered = computed(() => (filter.value === 'all' ? needsYou : needsYou.filter((r) => r.kind === filter.value)))
const filterItems = computed(() => [
  { label: `All ${needsYou.length}`, value: 'all' },
  { label: `Chats ${needsYou.filter((r) => r.kind === 'chat').length}`, value: 'chat' },
  { label: `Tickets ${needsYou.filter((r) => r.kind === 'ticket').length}`, value: 'ticket' },
  { label: `Tasks ${needsYou.filter((r) => r.kind === 'task').length}`, value: 'task' },
  { label: `Mentions ${needsYou.filter((r) => r.kind === 'mention').length}`, value: 'mention' },
])
const done = computed(() => setupSteps.filter((s) => s.done).length)
const showSetup = ref(true)
const wide = useMediaQuery('(min-width: 640px)')
// ?state=loading|empty|error shows the other states every data view needs (DESIGN.md, craft checklist).
const route = useRoute()
const state = computed(() =>
  route.query.state === 'loading' || route.query.state === 'empty' || route.query.state === 'error'
    ? route.query.state
    : 'ready',
)
const listState = computed(() => (state.value === 'loading' || state.value === 'error' ? state.value : 'ready'))
const rowsOr = <T,>(rows: T[]) => (state.value === 'empty' ? [] : rows)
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

    <div v-if="internal" class="mx-auto w-full max-w-6xl space-y-6">
      <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight text-highlighted">Good morning, Jane</h1>
          <p class="text-sm text-muted">
            Friday, December 11<template v-if="staff"> · {{ needsYou.length }} things need you</template>
          </p>
        </div>
        <!-- One quiet line of numbers instead of five tiles: they pushed the queue below the fold on phones. -->
        <p class="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          <span><b class="text-highlighted tabular-nums">12</b> open tickets</span>
          <span><b class="text-highlighted tabular-nums">2</b> unassigned chats</span>
          <span><b class="text-highlighted tabular-nums">4 min</b> median first reply</span>
        </p>
      </div>

      <!-- 1. Alerts: only when something is on fire. -->
      <div v-if="state === 'ready'" class="space-y-2">
        <UAlert
          v-for="a in alerts"
          :key="a.title"
          :color="a.kind === 'page' ? 'error' : 'warning'"
          variant="subtle"
          :icon="a.kind === 'page' ? 'i-lucide-siren' : 'i-lucide-circle-x'"
          :title="a.title"
          :description="a.meta"
          :orientation="wide ? 'horizontal' : 'vertical'"
          :actions="
            a.kind === 'page' && staff
              ? [
                  { label: 'Acknowledge', color: 'error' },
                  { label: 'Open', color: 'error', variant: 'ghost' },
                ]
              : [{ label: a.kind === 'page' ? 'Open' : a.action, color: 'neutral', variant: 'outline' }]
          "
        />
      </div>

      <!-- 2. Admins: setup checklist until done (dismissible). -->
      <section v-if="admin && showSetup" class="rounded-[10px] border border-default bg-default p-4">
        <div class="flex items-center gap-3">
          <UIcon name="i-lucide-rocket" class="size-5 text-muted" />
          <div class="min-w-0 flex-1">
            <h2 class="text-sm font-semibold text-highlighted">Finish setting up Acme Support</h2>
            <p class="text-xs text-muted">{{ done }} of {{ setupSteps.length }} done</p>
          </div>
          <UButton label="Hide" size="xs" color="neutral" variant="ghost" @click="showSetup = false" />
        </div>
        <UProgress :model-value="done" :max="setupSteps.length" size="sm" class="mt-3" />
        <ul class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="s in setupSteps"
            :key="s.title"
            class="flex items-start gap-3 rounded-lg p-2.5"
            :class="s.done ? 'opacity-60' : 'bg-muted'"
          >
            <UIcon
              :name="s.done ? 'i-lucide-circle-check' : 'i-lucide-circle'"
              class="mt-0.5 size-4 shrink-0"
              :class="s.done ? 'text-success' : 'text-dimmed'"
            />
            <span class="min-w-0">
              <span class="block text-sm font-medium text-highlighted" :class="s.done && 'line-through'">{{
                s.title
              }}</span>
              <span class="block text-xs text-muted">{{ s.text }}</span>
            </span>
          </li>
        </ul>
      </section>

      <div class="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div class="min-w-0 space-y-6">
          <!-- 3. Needs you: one queue across pages, chats, tickets, tasks and mentions. -->
          <QueueSection
            :title="role === 'viewer' ? 'For you' : 'Needs you'"
            icon="i-lucide-inbox"
            :rows="rowsOr(role === 'viewer' ? filtered.filter((r) => r.kind === 'mention') : filtered)"
            :state="listState"
            empty="Nothing is waiting on you. Nice."
            :empty-action="staff ? 'See unassigned tickets' : undefined"
          >
            <template #header>
              <UTabs
                v-if="role !== 'viewer' && state === 'ready'"
                v-model="filter"
                :items="filterItems"
                :content="false"
                size="xs"
                variant="link"
                :ui="{ indicator: 'transition-none' }"
                class="ml-auto hidden md:flex"
              />
            </template>
          </QueueSection>
          <QueueSection
            v-if="staff"
            title="Up for grabs"
            icon="i-lucide-hand"
            :rows="rowsOr(upForGrabs)"
            :state="listState"
            empty="Everything has someone on it."
            more="All unassigned"
            take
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

        <div class="min-w-0 space-y-6">
          <!-- Admins: team load and workspace health. -->
          <section
            v-if="admin && state !== 'empty'"
            class="overflow-hidden rounded-[10px] border border-default bg-default"
          >
            <header class="flex items-center gap-2 border-b border-default px-4 py-2.5">
              <UIcon name="i-lucide-users" class="size-4 text-muted" />
              <h2 class="text-sm font-semibold text-highlighted">Team load</h2>
              <span class="ml-auto text-xs text-muted">Chats · tickets · overdue</span>
            </header>
            <ul class="divide-y divide-default">
              <li v-for="p in teamLoad" :key="p.name" class="flex items-center gap-3 px-4 py-2.5">
                <UAvatar :alt="p.name" size="sm" />
                <span class="min-w-0 flex-1 truncate text-sm text-highlighted">
                  {{ p.name }}
                  <span v-if="p.status === 'paged'" class="ml-1.5 inline-flex items-center gap-1 text-xs text-error"
                    ><UIcon name="i-lucide-siren" class="size-3.5" />on a page</span
                  >
                </span>
                <span class="w-6 text-right text-sm tabular-nums">{{ p.chats }}</span>
                <span class="w-6 text-right text-sm tabular-nums">{{ p.tickets }}</span>
                <span
                  class="inline-flex w-10 items-center justify-end gap-1 text-sm tabular-nums"
                  :class="p.overdue ? 'font-semibold text-error' : 'text-dimmed'"
                  ><UIcon v-if="p.overdue" name="i-lucide-alarm-clock" class="size-3.5" aria-label="Overdue" />{{
                    p.overdue
                  }}</span
                >
              </li>
            </ul>
          </section>

          <section v-if="admin" class="overflow-hidden rounded-[10px] border border-default bg-default">
            <header class="flex items-center gap-2 border-b border-default px-4 py-2.5">
              <UIcon name="i-lucide-heart-pulse" class="size-4 text-muted" />
              <h2 class="text-sm font-semibold text-highlighted">Workspace health</h2>
              <span class="ml-auto text-xs text-muted"
                >Settings <UIcon name="i-lucide-arrow-right" class="size-3.5 align-[-2px]"
              /></span>
            </header>
            <ul class="divide-y divide-default">
              <li v-for="h in health" :key="h.title" class="flex items-center gap-3 px-4 py-2.5">
                <UIcon :name="h.icon" class="size-4 text-warning" />
                <span class="min-w-0 flex-1">
                  <span class="block text-sm font-medium text-highlighted">{{ h.title }}</span>
                  <span class="block truncate text-xs text-muted">{{ h.text }}</span>
                </span>
                <UButton label="Fix" size="xs" color="neutral" variant="outline" />
              </li>
            </ul>
          </section>

          <QueueSection
            title="Coming up"
            icon="i-lucide-calendar-clock"
            :rows="rowsOr(comingUp)"
            :state="listState"
            empty="No other tasks on your plate."
            more="My tasks"
          />
        </div>
      </div>
      <p class="hidden text-xs text-dimmed sm:block">
        <UKbd value="J" /> <UKbd value="K" /> to move, <UKbd value="Enter" /> to open<template v-if="staff"
          >, <UKbd value="A" /> to take</template
        >
      </p>
    </div>

    <!-- People outside the team: today's customer home stays; only names change (Chats, Status). -->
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
          <UIcon :name="c.i" class="size-5 text-primary" />
          <p class="mt-3 font-semibold text-highlighted">{{ c.t }}</p>
        </UCard>
      </div>
      <UCard><p class="text-sm text-muted">Your tickets · Your chats · Known issues (as today)</p></UCard>
    </div>
  </DesignShell>
</template>
