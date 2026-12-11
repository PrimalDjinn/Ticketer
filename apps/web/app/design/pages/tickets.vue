<script setup lang="ts">
/**
 * PROTOTYPE of the proposed list + detail pattern (design/ux/proposal.md § Patterns), shown on tickets:
 *  - header: title and count, one primary action that stays on phones (icon only);
 *  - toolbar: saved views on the left, search and filters on the right (one row; more filters in a popover);
 *  - body: the list, and on wide screens the selected item beside it (same as Chats); /tickets/:id stays a full page;
 *  - detail: header actions (status, assign, overflow), conversation, and one compact properties rail.
 */
import { tickets, useDesignRole } from '../mock'
import DesignShell from '../Shell.vue'

definePageMeta({ layout: false })
useSeoMeta({ title: 'Prototype: Tickets', robots: 'noindex' })
const { internal, staff } = useDesignRole()

const view = ref('active')
const views = [
  { label: 'Active', value: 'active', badge: '4' },
  { label: 'Mine', value: 'mine', badge: '2' },
  { label: 'Unassigned', value: 'unassigned', badge: '2' },
  { label: 'Public', value: 'public' },
]
const selectedId = ref(1)
// ?state=loading|empty|error: the other states of the list (DESIGN.md, craft checklist).
const route = useRoute()
const state = computed(() =>
  route.query.state === 'loading' || route.query.state === 'empty' || route.query.state === 'error'
    ? route.query.state
    : 'ready',
)
const selected = computed(() => tickets.find((t) => t.id === selectedId.value)!)
const overflow = computed(() => [
  [
    { label: selected.value.visibility === 'public' ? 'Make private' : 'Make public…', icon: 'i-lucide-globe' },
    { label: 'Create task in…', icon: 'i-lucide-folder-input' },
    { label: 'Page the team…', icon: 'i-lucide-siren' },
  ],
  [
    { label: 'Copy link', icon: 'i-lucide-link' },
    { label: 'Open full page', icon: 'i-lucide-maximize-2' },
  ],
  [{ label: 'Delete ticket…', icon: 'i-lucide-trash-2', color: 'error' as const }],
])
</script>

<template>
  <DesignShell title="Tickets" split>
    <template #actions>
      <UButton icon="i-lucide-plus" aria-label="New ticket" />
    </template>
    <template #toolbar>
      <UDashboardToolbar>
        <template #left>
          <UTabs
            v-if="internal"
            v-model="view"
            :items="views"
            :content="false"
            size="xs"
            variant="link"
            :ui="{ indicator: 'transition-none' }"
            class="-mb-px"
          />
        </template>
        <template #right>
          <UButton icon="i-lucide-search" size="sm" color="neutral" variant="ghost" aria-label="Search tickets" />
          <UButton icon="i-lucide-list-filter" size="sm" color="neutral" variant="ghost" aria-label="Filter" />
        </template>
      </UDashboardToolbar>
    </template>

    <ul
      v-if="state === 'loading'"
      class="-mx-4 -my-4 divide-y divide-default sm:-mx-6 sm:-my-6"
      aria-busy="true"
      aria-label="Loading tickets"
    >
      <li v-for="n in 6" :key="n" class="flex items-start gap-3 px-4 py-3 sm:px-6">
        <USkeleton class="mt-1 size-6 rounded-full" />
        <span class="flex-1 space-y-1.5"><USkeleton class="h-3.5 w-3/4" /><USkeleton class="h-3 w-1/2" /></span>
        <USkeleton class="h-4 w-12 rounded-full" />
      </li>
    </ul>
    <UAlert
      v-else-if="state === 'error'"
      color="error"
      variant="subtle"
      icon="i-lucide-cloud-off"
      title="Couldn't load tickets"
      description="Check your connection, then try again. Your filters are kept."
      :actions="[{ label: 'Try again', icon: 'i-lucide-rotate-cw', color: 'neutral', variant: 'outline' }]"
    />
    <UEmpty
      v-else-if="state === 'empty'"
      variant="outline"
      icon="i-lucide-life-buoy"
      title="No active tickets"
      description="When someone reports an issue, from the help page, a chat or another app, it lands here."
      :actions="[{ label: 'Copy help page link', icon: 'i-lucide-link', color: 'neutral', variant: 'outline' }]"
    />
    <ul v-else class="-mx-4 -my-4 divide-y divide-default sm:-mx-6 sm:-my-6">
      <li v-for="t in tickets" :key="t.id">
        <button
          type="button"
          class="relative flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors outline-none hover:bg-elevated/50 focus-visible:bg-elevated sm:px-6"
          :class="t.id === selectedId && 'bg-elevated'"
          @click="selectedId = t.id"
        >
          <span v-if="t.urgent" class="absolute inset-y-2 left-0 w-0.5 rounded-r bg-error" aria-hidden="true" />
          <UChip :show="t.unread" color="primary" position="top-left" class="mt-1">
            <UAvatar :alt="t.reporter" size="xs" />
          </UChip>
          <span class="min-w-0 flex-1">
            <span class="flex items-center gap-2">
              <UIcon v-if="t.urgent" name="i-lucide-flame" class="size-3.5 shrink-0 text-error" aria-label="Urgent" />
              <UIcon
                v-if="t.visibility === 'public'"
                name="i-lucide-globe"
                class="size-3.5 shrink-0 text-info"
                aria-label="Public"
              />
              <span class="truncate text-sm" :class="t.unread ? 'font-semibold text-highlighted' : 'text-default'">{{
                t.title
              }}</span>
            </span>
            <span class="block truncate text-xs text-muted"
              ><span class="font-mono text-dimmed">#{{ t.ref }}</span> · {{ t.reporter }} ·
              {{ t.assignee ?? 'Unassigned' }}</span
            >
          </span>
          <span class="flex shrink-0 flex-col items-end gap-1">
            <span class="text-xs text-dimmed tabular-nums">{{ t.updated }}</span>
            <span
              class="status-pill"
              :class="
                t.status === 'Open'
                  ? 'bg-info/10 text-info'
                  : t.status === 'Pending'
                    ? 'bg-warning/10 text-warning'
                    : 'bg-success/10 text-success'
              "
              >{{ t.status }}</span
            >
          </span>
        </button>
      </li>
    </ul>

    <template #detail>
      <UDashboardPanel v-if="state !== 'ready'" id="design-ticket-none" class="hidden lg:flex">
        <template #body>
          <div class="flex flex-1 flex-col items-center justify-center gap-1 text-center text-sm text-muted">
            <UIcon name="i-lucide-life-buoy" class="size-8 text-dimmed" />
            No ticket selected
          </div>
        </template>
      </UDashboardPanel>
      <UDashboardPanel v-else id="design-ticket-detail" class="hidden lg:flex">
        <template #header>
          <UDashboardNavbar :toggle="false">
            <template #title>
              <span class="font-mono text-sm text-muted">#{{ selected.ref }}</span>
            </template>
            <template #right>
              <template v-if="staff">
                <UButton
                  v-if="!selected.assignee"
                  label="Assign to me"
                  icon="i-lucide-user-check"
                  size="sm"
                  color="neutral"
                  variant="outline"
                />
                <USelect
                  :model-value="selected.status"
                  :items="['Open', 'Pending', 'Resolved', 'Closed']"
                  size="sm"
                  class="w-32"
                  aria-label="Status"
                />
                <UDropdownMenu :items="overflow" :content="{ align: 'end' }">
                  <UButton
                    icon="i-lucide-ellipsis"
                    size="sm"
                    color="neutral"
                    variant="ghost"
                    aria-label="More actions"
                  />
                </UDropdownMenu>
              </template>
            </template>
          </UDashboardNavbar>
        </template>
        <template #body>
          <div class="grid gap-6 xl:grid-cols-[1fr_15rem]">
            <div class="min-w-0 space-y-5">
              <div>
                <h1 class="text-xl font-semibold text-highlighted">{{ selected.title }}</h1>
                <p class="mt-2 text-sm text-default">{{ selected.body }}</p>
              </div>
              <div class="space-y-3">
                <div class="rounded-lg bg-elevated/50 p-3 text-sm">
                  <b>{{ selected.reporter }}</b> <span class="text-xs text-muted">· 2h</span>
                  <p class="mt-1">It happens on every browser I tried.</p>
                </div>
                <div class="rounded-lg border border-dashed border-warning/50 bg-warning/5 p-3 text-sm">
                  <b>Peter Otieno</b> <UBadge label="Internal note" color="warning" variant="subtle" size="sm" />
                  <span class="text-xs text-muted">· 1h</span>
                  <p class="mt-1">Probably the session cookie from the old reset flow.</p>
                </div>
              </div>
              <UTextarea placeholder="Reply to Amina… (@ to mention, / for saved replies)" :rows="3" class="w-full" />
            </div>
            <aside class="space-y-4 text-sm">
              <dl class="space-y-3">
                <div class="flex justify-between gap-2">
                  <dt class="text-muted">Assignee</dt>
                  <dd class="text-highlighted">{{ selected.assignee ?? '—' }}</dd>
                </div>
                <div class="flex justify-between gap-2">
                  <dt class="text-muted">Urgency</dt>
                  <dd class="inline-flex items-center gap-1" :class="selected.urgent ? 'text-error' : ''">
                    <UIcon v-if="selected.urgent" name="i-lucide-flame" class="size-3.5" />{{
                      selected.urgent ? 'Urgent' : 'Normal'
                    }}
                  </dd>
                </div>
                <div class="flex justify-between gap-2">
                  <dt class="text-muted">Visibility</dt>
                  <dd>{{ selected.visibility === 'public' ? 'Public' : 'Private' }}</dd>
                </div>
                <div class="flex justify-between gap-2">
                  <dt class="text-muted">Labels</dt>
                  <dd><UBadge label="login" color="neutral" variant="outline" size="sm" /></dd>
                </div>
                <div class="flex justify-between gap-2">
                  <dt class="text-muted">Followers</dt>
                  <dd>3 · <span class="text-primary">Unfollow</span></dd>
                </div>
              </dl>
              <USeparator />
              <div>
                <p class="mb-1.5 text-xs font-medium text-dimmed">Linked</p>
                <ul class="space-y-1.5">
                  <li class="flex items-center gap-2">
                    <UIcon name="i-lucide-messages-square" class="size-4 text-emerald-600" /> Chat with Amina
                  </li>
                  <li class="flex items-center gap-2">
                    <UIcon name="i-lucide-square-check-big" class="size-4 text-violet-600" /> WEB-7 Reset flow cookie
                  </li>
                </ul>
              </div>
            </aside>
          </div>
        </template>
      </UDashboardPanel>
    </template>
  </DesignShell>
</template>
