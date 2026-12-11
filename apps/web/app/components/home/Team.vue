<script setup lang="ts">
import { useDebounceFn, useIntervalFn } from '@vueuse/core'
/**
 * The team's Home: what needs you now (design/ux/decisions.md, package 3; docs/use/home.md). In order: one alert for
 * pages nobody has acknowledged (and services down), **Needs you** beside **Unassigned chats** and **Unassigned
 * tickets**, an admin's setup while it's incomplete, then **Coming up this week** and **Waiting on others** (closed).
 * One request (/api/me/queue), kept fresh over realtime and every minute while visible (monitors have no events).
 * Viewers see **For you**, read-only: no Take, no Acknowledge. J/K move, Enter opens, A takes.
 */
const { staff, admin, user } = useAccess()
const session = useUserSession()
const toast = useToast()
const identity = `${user.value?.id}:${user.value?.role}`
const currentIdentity = () => `${user.value?.id}:${user.value?.role}`
const key = `home-queue:${identity}`
const request = useRequestFetch()
const mentionPage = ref(1)
const { cookiePath } = useSitePaths()
const browserZone = useCookie<string | null>(HOME_ZONE_COOKIE, {
  path: cookiePath,
  sameSite: 'lax',
  maxAge: 60 * 60 * 24 * 365,
  encode: (value) => encodeURIComponent(value ?? ''),
  decode: (value) => {
    if (!value) return null
    try {
      return decodeURIComponent(value)
    } catch {
      return null
    }
  },
})
const lifetime = new AbortController()
const app = useNuxtApp()
const fetched = useAsyncData(
  key,
  async (_, { signal }) => {
    const answer = await request<QueueDTO>('/api/me/queue', {
      query: {
        ...(mentionPage.value !== 1 ? { mentionPage: mentionPage.value } : {}),
        // Native requests deliberately carry no cookies. Resolve the zone before the first fetch.
        ...(__NATIVE__ && import.meta.client
          ? { timeZone: homeTimeZone(null, Intl.DateTimeFormat().resolvedOptions().timeZone) }
          : {}),
      },
      signal: AbortSignal.any([signal, lifetime.signal]),
    })
    if (`${answer.owner.id}:${answer.owner.role}` !== identity || currentIdentity() !== identity) {
      throw createError({ statusCode: 403, message: 'Account access changed' })
    }
    return answer
  },
  {
    lazy: true,
    watch: [mentionPage],
    getCachedData: (key, app) => (app.isHydrating ? app.payload.data[key] : undefined),
  },
)
const { value: data, loading, failed, stale, reset } = useKeptData(fetched)
const refresh = () =>
  !lifetime.signal.aborted && currentIdentity() === identity ? fetched.refresh({ dedupe: 'cancel' }) : Promise.resolve()
watch(
  () => fetched.error.value,
  (e) => {
    if (
      e &&
      [401, 403, 404].includes(e.status ?? e.statusCode ?? 0) &&
      currentIdentity() === identity &&
      import.meta.client
    ) {
      delete app.payload.data[key]
      void session.fetch()
    }
  },
)
function discard() {
  lifetime.abort()
  reset()
  fetched.clear()
}
watch(currentIdentity, discard, { flush: 'sync' })
onBeforeUnmount(discard)
onMounted(async () => {
  const zone = homeTimeZone(null, Intl.DateTimeFormat().resolvedOptions().timeZone)
  browserZone.value = zone
  await nextTick()
  // SSR has already used the hint (or UTC). A lazy client navigation uses the newly written cookie.
  if (data.value?.followsBrowser && data.value.timeZone !== zone) void refresh()
})
const notifications = useNotifications()
const readVersion = useState('notifications-read-version', () => 0)
watch(readVersion, () => refresh())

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
  return kind.value === 'all' ? items : (data.value?.byKind[kind.value] ?? [])
})
const needsMore = computed(() => {
  if (kind.value !== 'all') {
    const to = KIND_LIST[kind.value]
    return to ? { label: `All ${KIND_LABEL[kind.value].toLowerCase()}`, to } : null
  }
  return null
})
watch(kind, () => {
  mentionPage.value = 1
})
const needsCapped = computed(() => kind.value === 'all' && needs.value.all > needsItems.value.length)
watch(
  () => needs.value.mention,
  (n) => {
    if (mentionPage.value > Math.max(1, Math.ceil(n / 25))) mentionPage.value = Math.max(1, Math.ceil(n / 25))
  },
)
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
  path: cookiePath,
})
const setup = computed(() => (admin.value ? (data.value?.setup ?? null) : null))
// The checklist leads only on a first-run Home: nothing to do and nothing waiting.
const quiet = computed(
  () =>
    !!totals.value &&
    !totals.value.pages &&
    !data.value?.servicesDown.length &&
    !totals.value.waiting &&
    !totals.value.comingUp &&
    !totals.value.needsYou.all &&
    !totals.value.unassignedChats &&
    !totals.value.unassignedTickets,
)

async function dismiss(item: QueueItem) {
  if (!item.mentionId || lifetime.signal.aborted || currentIdentity() !== identity) return
  try {
    await $fetch(`/api/notifications/${item.mentionId}/read-mentions`, { method: 'POST' })
    if (lifetime.signal.aborted || currentIdentity() !== identity) return
    await Promise.all([refresh(), notifications.refresh()])
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}

async function openItem(item: QueueItem) {
  await dismiss(item)
  if (item.to && !lifetime.signal.aborted && currentIdentity() === identity) await navigateTo(item.to)
}

// --- Take ----------------------------------------------------------------------------------------------------------
const taking = ref<string | null>(null)
async function take(item: QueueItem) {
  if (taking.value) return
  taking.value = item.key
  try {
    await $fetch(`/api/${item.kind === 'chat' ? 'conversations' : 'tickets'}/${item.id}/take`, { method: 'POST' })
    // Open it only once it's yours.
    if (!lifetime.signal.aborted && currentIdentity() === identity) {
      await dismiss(item)
      if (item.to && !lifetime.signal.aborted && currentIdentity() === identity) await navigateTo(item.to)
    }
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
            <NuxtTime
              v-if="data"
              :datetime="`${data.today}T00:00:00Z`"
              time-zone="UTC"
              weekday="long"
              month="long"
              day="numeric"
            />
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
              @dismiss="dismiss"
              @open="openItem"
            >
              <template v-if="filters.length > 1 || needsCapped" #filters>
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
              <div v-if="needsCapped" class="px-4 py-2 text-xs text-muted">
                Choose a kind to see more and its full list.
              </div>
              <div
                v-if="kind === 'mention' && needs.mention > 25"
                class="flex items-center justify-between gap-2 px-4 py-2"
              >
                <UButton
                  label="Previous mentions"
                  color="neutral"
                  variant="ghost"
                  :disabled="mentionPage === 1 || fetched.status.value === 'pending'"
                  class="max-sm:min-h-11"
                  @click="mentionPage--"
                />
                <UButton
                  label="More mentions"
                  color="neutral"
                  variant="ghost"
                  :disabled="mentionPage * 25 >= needs.mention || fetched.status.value === 'pending'"
                  class="max-sm:min-h-11"
                  @click="mentionPage++"
                />
              </div>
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
                @dismiss="dismiss"
                @open="openItem"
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
                @dismiss="dismiss"
                @open="openItem"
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
              @dismiss="dismiss"
              @open="openItem"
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
              @dismiss="dismiss"
              @open="openItem"
              collapsible
            >
              <ULink
                v-if="totals?.waiting && totals.waiting > (sections?.waiting.length ?? 0)"
                to="/conversations?view=mine"
                class="block px-4 py-2 text-xs text-muted max-sm:min-h-11"
                >My chats →</ULink
              >
            </HomeQueueSection>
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
