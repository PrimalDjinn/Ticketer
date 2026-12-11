<script setup lang="ts">
import { useDebounceFn, useIntervalFn } from '@vueuse/core'
/**
 * The team's Home: what needs you now (design/ux/decisions.md, package 3; docs/use/home.md). In order: one alert for
 * pages nobody has acknowledged (and services down), **Needs you** beside **Unassigned chats** and **Unassigned
 * tickets**, an admin's setup while it's incomplete, then **Coming up this week** and **Waiting on others** (closed).
 * One request (/api/me/queue), kept fresh over realtime and every minute while visible (monitors have no events).
 * Viewers see **For you**, read-only: no Take, no Acknowledge. J/K move, Enter opens, A takes.
 */
const { staff, admin } = useAccess()
const toast = useToast()
const fetched = useFetch<QueueDTO>('/api/me/queue', { key: 'home-queue', lazy: true })
const { refresh } = fetched
const { value: data, loading, failed, stale } = useKeptData(fetched)

const refreshSoon = useDebounceFn(() => refresh(), 600)
for (const type of [
  'ticket.created',
  'ticket.updated',
  'ticket.deleted',
  'comment.created',
  'comment.deleted',
  'conversation.updated',
  'conversation.message',
  'conversation.read',
  'task.created',
  'task.updated',
  'task.deleted',
  'page.updated',
  'notification',
] as const)
  onRealtime(type, refreshSoon)
onRealtimeResync(refreshSoon)
useIntervalFn(() => {
  if (document.visibilityState === 'visible') refreshSoon()
}, 60_000)

const empty = { all: 0, chat: 0, ticket: 0, task: 0, mention: 0 }
const totals = computed(() => data.value?.totals)
const sections = computed(() => data.value?.sections)

// --- Needs you, and its filter -------------------------------------------------------------------------------------
type Kind = QueueItem['kind']
const kind = ref<Kind | 'all'>('all')
const KIND_LABEL: Record<Kind, string> = { chat: 'Chats', ticket: 'Tickets', task: 'Tasks', mention: 'Mentions' }
const KIND_LIST: Record<Kind, string | null> = {
  chat: '/conversations?view=mine',
  ticket: '/tickets?assignee=me&status=Open',
  task: '/my-tasks',
  mention: null,
}
const needs = computed(() => totals.value?.needsYou ?? empty)
const filters = computed(() =>
  (['chat', 'ticket', 'task', 'mention'] as const)
    .filter((k) => needs.value[k] > 0)
    .map((k) => ({ k, n: needs.value[k] })),
)
const needsItems = computed(() => {
  const items = sections.value?.needsYou ?? []
  return kind.value === 'all' ? items : items.filter((x) => x.kind === kind.value)
})
const needsMore = computed(() => {
  if (kind.value !== 'all') {
    const to = KIND_LIST[kind.value]
    return to ? { label: `All ${KIND_LABEL[kind.value].toLowerCase()}`, to } : null
  }
  return null
})
watch(filters, (list) => {
  if (kind.value !== 'all' && !list.some((f) => f.k === kind.value)) kind.value = 'all'
})

// --- The headline: one line of numbers, each a link -------------------------------------------------------------
const headline = computed(() =>
  totals.value
    ? [
        { n: totals.value.openTickets, label: 'open tickets', to: '/tickets?status=Open' },
        { n: totals.value.unassignedChats, label: 'unassigned chats', to: '/conversations?view=unassigned' },
        { n: totals.value.unassignedTickets, label: 'unassigned tickets', to: '/tickets?assignee=none&status=Open' },
      ]
    : [],
)

// --- Setup (admins) ----------------------------------------------------------------------------------------------
const setupHidden = useCookie<'1' | null>('tenzi-home-setup-hidden', {
  maxAge: 60 * 60 * 24 * 365,
  sameSite: 'lax',
  default: () => null,
})
const setup = computed(() => (admin.value ? (data.value?.setup ?? null) : null))
// The checklist leads only on a first-run Home: nothing to do and nothing waiting.
const quiet = computed(
  () =>
    !!totals.value &&
    !totals.value.pages &&
    !totals.value.needsYou.all &&
    !totals.value.unassignedChats &&
    !totals.value.unassignedTickets,
)

// --- Take ----------------------------------------------------------------------------------------------------------
const taking = ref<string | null>(null)
async function take(item: QueueItem) {
  if (taking.value) return
  taking.value = item.key
  try {
    await $fetch(`/api/${item.kind === 'chat' ? 'conversations' : 'tickets'}/${item.id}/take`, { method: 'POST' })
    // Open it only once it's yours.
    await navigateTo(item.to)
  } catch (e) {
    toast.add({ title: errorMessage(e), icon: 'i-lucide-hand', color: 'warning' })
    await refresh()
  } finally {
    taking.value = null
  }
}

// --- Keyboard: J/K (or arrows) move through every row, Enter opens, A takes ----------------------------------------
const root = useTemplateRef<HTMLElement>('root')
function links() {
  return [...(root.value?.querySelectorAll<HTMLElement>('[data-queue-link]') ?? [])].filter((el) => el.offsetParent)
}
function move(by: number) {
  const all = links()
  if (!all.length) return
  const at = all.indexOf(document.activeElement as HTMLElement)
  all[Math.max(0, Math.min(all.length - 1, at < 0 ? 0 : at + by))]?.focus()
}
function takeFocused() {
  const row = (document.activeElement as HTMLElement | null)?.closest('[data-queue-row]')
  row?.querySelector<HTMLButtonElement>('button[aria-label^="Take "]')?.click()
}
defineShortcuts({
  j: () => move(1),
  k: () => move(-1),
  arrowdown: () => move(1),
  arrowup: () => move(-1),
  a: () => staff.value && takeFocused(),
})
</script>

<template>
  <UDashboardPanel id="dashboard">
    <template #header>
      <AppNavbar title="Home">
        <template #right>
          <UButton
            to="/tickets/new"
            icon="i-lucide-plus"
            label="New ticket"
            aria-label="New ticket"
            class="max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center"
            :ui="{ label: 'hidden min-[360px]:inline' }"
          />
        </template>
      </AppNavbar>
    </template>

    <template #body>
      <div ref="root" class="mx-auto w-full max-w-6xl space-y-5">
        <div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <p class="text-sm text-muted">
            <NuxtTime :datetime="Date.now()" weekday="long" month="long" day="numeric" />
          </p>
          <p v-if="headline.length" class="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted" data-headline>
            <NuxtLink v-for="h in headline" :key="h.label" :to="h.to" class="hover:text-highlighted">
              <span class="font-semibold text-highlighted tabular-nums">{{ h.n }}</span> {{ h.label }}
            </NuxtLink>
          </p>
        </div>

        <!-- Couldn't load anything: say so, never "nothing to do". -->
        <UAlert
          v-if="failed"
          color="error"
          variant="subtle"
          icon="i-lucide-cloud-off"
          title="Couldn’t load your work"
          description="Check your connection, then try again."
          :actions="[
            {
              label: 'Try again',
              icon: 'i-lucide-refresh-cw',
              color: 'neutral',
              variant: 'outline',
              class: 'max-sm:min-h-11',
              onClick: () => refresh(),
            },
          ]"
          data-home-state="failed"
        />
        <template v-else>
          <UAlert
            v-if="stale"
            color="warning"
            variant="subtle"
            icon="i-lucide-refresh-cw-off"
            title="This may be out of date"
            description="The last refresh failed, so this is what Home showed before."
            :actions="[
              {
                label: 'Try again',
                color: 'neutral',
                variant: 'outline',
                class: 'max-sm:min-h-11',
                onClick: () => refresh(),
              },
            ]"
            data-home-state="stale"
          />

          <HomeSetup v-if="setup && quiet && !setupHidden" :steps="setup" lead @hide="setupHidden = '1'" />

          <HomePageAlert
            v-if="data"
            :pages="data.pages"
            :total="data.totals.pages"
            :down="data.servicesDown"
            @changed="refresh()"
          />

          <!-- grid-cols-1: one column that can't grow past the screen on phones. -->
          <div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
            <HomeQueueSection
              id="needs-you"
              :title="staff ? 'Needs you' : 'For you'"
              icon="i-lucide-inbox"
              :items="needsItems"
              :total="kind === 'all' ? needs.all : needs[kind]"
              :more="needsMore"
              :empty="
                kind === 'all' ? 'Nothing is waiting on you.' : `No ${KIND_LABEL[kind].toLowerCase()} waiting on you.`
              "
              :loading="loading"
              @take="take"
            >
              <template v-if="filters.length > 1" #filters>
                <div
                  class="flex basis-full flex-wrap items-center gap-1 sm:ml-2 sm:basis-auto"
                  role="group"
                  aria-label="Show"
                >
                  <UButton
                    size="xs"
                    :color="kind === 'all' ? 'primary' : 'neutral'"
                    :variant="kind === 'all' ? 'soft' : 'ghost'"
                    label="All"
                    :aria-pressed="kind === 'all'"
                    class="max-sm:min-h-11"
                    @click="kind = 'all'"
                  />
                  <UButton
                    v-for="f in filters"
                    :key="f.k"
                    size="xs"
                    :color="kind === f.k ? 'primary' : 'neutral'"
                    :variant="kind === f.k ? 'soft' : 'ghost'"
                    :aria-pressed="kind === f.k"
                    class="max-sm:min-h-11"
                    @click="kind = f.k"
                  >
                    {{ KIND_LABEL[f.k] }} <span class="tabular-nums">{{ f.n }}</span>
                  </UButton>
                </div>
              </template>
            </HomeQueueSection>

            <div class="min-w-0 space-y-5">
              <HomeQueueSection
                id="unassigned-chats"
                title="Unassigned chats"
                icon="i-lucide-messages-square"
                :items="sections?.unassignedChats ?? []"
                :total="totals?.unassignedChats ?? 0"
                :more="{ label: 'All unassigned chats', to: '/conversations?view=unassigned' }"
                empty="Every chat has someone on it."
                :loading="loading"
                :takeable="staff"
                :taking="taking"
                @take="take"
              />
              <HomeQueueSection
                id="unassigned-tickets"
                title="Unassigned tickets"
                icon="i-lucide-life-buoy"
                :items="sections?.unassignedTickets ?? []"
                :total="totals?.unassignedTickets ?? 0"
                :more="{ label: 'All unassigned tickets', to: '/tickets?assignee=none&status=Open' }"
                empty="Every open ticket has someone on it."
                :loading="loading"
                :takeable="staff"
                :taking="taking"
                @take="take"
              />
            </div>
          </div>

          <HomeSetup v-if="setup && !quiet && !setupHidden" :steps="setup" :lead="false" @hide="setupHidden = '1'" />

          <div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
            <HomeQueueSection
              id="coming-up"
              title="Coming up this week"
              icon="i-lucide-calendar-clock"
              :items="sections?.comingUp ?? []"
              :total="totals?.comingUp ?? 0"
              :more="{ label: 'My tasks', to: '/my-tasks' }"
              empty="Nothing due in the next 7 days."
              :loading="loading"
            />
            <HomeQueueSection
              id="waiting"
              title="Waiting on others"
              icon="i-lucide-hourglass"
              :items="sections?.waiting ?? []"
              :total="totals?.waiting ?? 0"
              :more="staff ? { label: 'Pending tickets', to: '/tickets?assignee=me&status=Pending' } : null"
              empty="Nothing is waiting on anyone else."
              :loading="loading"
              collapsible
            />
          </div>
        </template>

        <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-dimmed">
          <span class="hidden sm:inline">
            <UKbd value="J" /> <UKbd value="K" /> to move, <UKbd>Enter</UKbd> to open<template v-if="staff"
              >, <UKbd value="A" /> to take</template
            >
          </span>
          <UButton
            v-if="setup && setupHidden"
            label="Show setup"
            size="xs"
            color="neutral"
            variant="link"
            class="p-0 max-sm:min-h-11"
            @click="setupHidden = null"
          />
        </p>
      </div>
    </template>
  </UDashboardPanel>
</template>
