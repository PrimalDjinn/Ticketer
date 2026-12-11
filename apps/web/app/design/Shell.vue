<script setup lang="ts">
/**
 * PROTOTYPE of the app shell as agreed in design/ux/decisions.md (package 1). Mock data only.
 *  - Sidebar: Home and the work queues first, then Operations (Monitoring, Paging, Status page), then Projects
 *    (collapsible, alphabetical, at most 6 + the current one, All projects always shown); People and Settings sit in
 *    the footer with the account menu, so they never scroll away.
 *  - One "New" menu for everything you can create; notifications only in the top bar.
 *  - Top bar: title, page actions, then direct messages and notifications. The live-updates dot shows only on trouble.
 *  - Phones: a bottom tab bar with the four most used places and "More" (the sidebar).
 */
import type { NavigationMenuItem, DropdownMenuItem } from '@nuxt/ui'
import { counts, designRoles, me, projects, useDesignRole } from './mock'

const props = defineProps<{
  title: string
  /** List + detail: the list panel gets a fixed share and the #detail slot the rest. */ split?: boolean
}>()
const { role, internal, staff, admin } = useDesignRole()
const route = useRoute()
const colorMode = useColorMode()
const sidebarOpen = ref(false)
const notificationsOpen = ref(false)

const here = (to: string) => route.path === to

const mainLinks = computed<NavigationMenuItem[]>(() =>
  internal.value
    ? [
        {
          label: 'Home',
          icon: 'i-lucide-house',
          to: '/_design/home-agent',
          active: here('/_design/home-agent') || here('/_design/home-admin'),
        },
        {
          label: 'Chats',
          icon: 'i-lucide-messages-square',
          to: '/_design/tickets',
          active: false,
          badge: { label: `${counts.chatsUnread} new`, color: 'primary' as const, variant: 'subtle' as const },
        },
        {
          label: 'Tickets',
          icon: 'i-lucide-life-buoy',
          to: '/_design/tickets',
          active: here('/_design/tickets'),
          badge: String(counts.ticketsOpen),
        },
        {
          label: 'My tasks',
          icon: 'i-lucide-circle-check-big',
          to: '/_design/home-agent',
          active: false,
          badge: String(counts.myTasks),
        },
      ]
    : [
        { label: 'Home', icon: 'i-lucide-house', to: '/_design/home-agent', active: !here('/_design/tickets') },
        { label: 'My tickets', icon: 'i-lucide-life-buoy', to: '/_design/tickets', active: here('/_design/tickets') },
        { label: 'Status', icon: 'i-lucide-activity', to: '/_design', active: false },
      ],
)

const projectsOpen = ref(true)
const PROJECT_CAP = 6
const projectLinks = computed<NavigationMenuItem[]>(() => [
  ...projects.slice(0, PROJECT_CAP).map((p) => ({
    label: p.name,
    to: '/_design/tickets',
    active: false,
    badge: String(p.open),
    slot: 'project' as const,
    dot: p.dot,
  })),
  { label: `All projects (${projects.length})`, icon: 'i-lucide-folder-kanban', to: '/_design', active: false },
])

const opsLinks = computed<NavigationMenuItem[]>(() => [
  {
    label: 'Monitoring',
    icon: 'i-lucide-activity',
    to: '/_design',
    active: false,
    badge: { label: `${counts.monitorsDown} down`, color: 'error' as const, variant: 'subtle' as const },
  },
  {
    label: 'Paging',
    icon: 'i-lucide-siren',
    to: '/_design',
    active: false,
    // Unacknowledged open pages only; no badge at zero. Always shown to the team, set up or not.
    badge: counts.pagesOpen
      ? { label: String(counts.pagesOpen), color: 'error' as const, variant: 'solid' as const }
      : undefined,
  },
  { label: 'Status page', icon: 'i-lucide-globe', to: '/_design', active: false },
])

const adminLinks = computed<NavigationMenuItem[]>(() =>
  admin.value
    ? [
        { label: 'People', icon: 'i-lucide-users', to: '/_design', active: false },
        {
          label: 'Settings',
          icon: 'i-lucide-settings',
          to: '/_design/settings',
          active: route.path.startsWith('/_design/settings'),
        },
      ]
    : [],
)

const createItems = computed<DropdownMenuItem[][]>(() => [
  [
    { label: 'Ticket', icon: 'i-lucide-life-buoy', kbds: ['c', 't'] },
    ...(staff.value
      ? [
          { label: 'Task', icon: 'i-lucide-square-check-big', kbds: ['c', 'k'] },
          { label: 'Project', icon: 'i-lucide-folder-plus' },
        ]
      : []),
  ],
  ...(admin.value
    ? [
        [
          { label: 'Monitor', icon: 'i-lucide-activity' },
          { label: 'Invite people', icon: 'i-lucide-user-plus' },
        ],
      ]
    : []),
])

const accountItems = computed<DropdownMenuItem[][]>(() => [
  [{ type: 'label', label: me.email }],
  [
    { label: 'Profile', icon: 'i-lucide-user', to: '/_design' },
    { label: 'Notifications', icon: 'i-lucide-bell', to: '/_design' },
    ...(internal.value ? [{ label: 'Paging', icon: 'i-lucide-siren', to: '/_design' }] : []),
    { label: 'Security', icon: 'i-lucide-shield', to: '/_design' },
  ],
  [
    {
      label: 'Theme',
      icon: 'i-lucide-sun-moon',
      children: [
        { label: 'Light', icon: 'i-lucide-sun', onSelect: () => (colorMode.preference = 'light') },
        { label: 'Dark', icon: 'i-lucide-moon', onSelect: () => (colorMode.preference = 'dark') },
        { label: 'System', icon: 'i-lucide-monitor', onSelect: () => (colorMode.preference = 'system') },
      ],
    },
    { label: 'Keyboard shortcuts', icon: 'i-lucide-keyboard', kbds: ['?'] },
    { label: 'Help and docs', icon: 'i-lucide-book-open' },
  ],
  [{ label: 'Sign out', icon: 'i-lucide-log-out' }],
])

const roleItems = designRoles.map((r) => ({ label: r.label, value: r.value }))

// The phone tab bar.
const tabs = computed<{ label: string; icon: string; to: string; on?: boolean; active?: boolean; badge?: number }[]>(
  () =>
    internal.value
      ? [
          {
            label: 'Home',
            icon: 'i-lucide-house',
            to: '/_design/home-agent',
            on: here('/_design/home-agent') || here('/_design/home-admin'),
          },
          {
            label: 'Chats',
            icon: 'i-lucide-messages-square',
            to: '/_design/tickets',
            active: false,
            badge: counts.chatsUnread,
          },
          { label: 'Tickets', icon: 'i-lucide-life-buoy', to: '/_design/tickets', on: here('/_design/tickets') },
          { label: 'Tasks', icon: 'i-lucide-circle-check-big', to: '/_design/home-agent' },
        ]
      : [
          { label: 'Home', icon: 'i-lucide-house', to: '/_design/home-agent', on: !here('/_design/tickets') },
          { label: 'Tickets', icon: 'i-lucide-life-buoy', to: '/_design/tickets', on: here('/_design/tickets') },
          { label: 'Status', icon: 'i-lucide-activity', to: '/_design', active: false },
        ],
)
</script>

<template>
  <UDashboardGroup unit="rem" storage="local" storage-key="tenzi-design">
    <UDashboardSidebar
      v-model:open="sidebarOpen"
      collapsible
      resizable
      class="bg-muted"
      :ui="{ footer: 'lg:border-t lg:border-default' }"
    >
      <template #header="{ collapsed }">
        <div class="flex w-full items-center justify-between gap-2">
          <span class="flex min-w-0 items-center gap-2 px-1 font-semibold text-highlighted">
            <span class="grid size-7 shrink-0 place-items-center rounded-[7px] bg-inverted text-inverted"
              ><UIcon name="i-lucide-ticket-check" class="size-4"
            /></span>
            <span v-if="!collapsed" class="truncate text-[15px]">Acme Support</span>
          </span>
        </div>
      </template>

      <template #default="{ collapsed }">
        <div class="flex items-center gap-1.5" :class="collapsed && 'flex-col'">
          <UDashboardSearchButton
            :collapsed="collapsed"
            :kbds="[]"
            label="Search"
            class="min-w-0 bg-transparent ring-default"
            :class="!collapsed && 'flex-1'"
          />
          <UDropdownMenu v-if="internal" :items="createItems" :content="{ align: 'end' }">
            <!-- Neutral: the page's own primary action is the one accent in view. -->
            <UButton
              icon="i-lucide-plus"
              :label="collapsed ? undefined : 'New'"
              :square="collapsed"
              color="neutral"
              variant="outline"
              aria-label="Create"
            />
          </UDropdownMenu>
        </div>

        <UNavigationMenu
          :collapsed="collapsed"
          :items="mainLinks"
          orientation="vertical"
          tooltip
          :ui="{ linkTrailingBadge: 'tabular-nums' }"
        />

        <template v-if="internal">
          <p v-if="!collapsed" class="mt-3 px-2.5 text-xs font-medium text-dimmed">Operations</p>
          <UNavigationMenu
            :collapsed="collapsed"
            :items="opsLinks"
            orientation="vertical"
            tooltip
            :ui="{ linkTrailingBadge: 'tabular-nums' }"
          />

          <!-- Collapsible; the open/closed state would be remembered per person. -->
          <button
            v-if="!collapsed"
            type="button"
            class="mt-3 flex items-center gap-1 rounded px-2.5 text-xs font-medium text-dimmed hover:text-muted focus-visible:outline-2 focus-visible:outline-primary"
            :aria-expanded="projectsOpen"
            @click="projectsOpen = !projectsOpen"
          >
            Projects
            <UIcon :name="projectsOpen ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="size-3.5" />
          </button>
          <UNavigationMenu
            v-if="projectsOpen || collapsed"
            :collapsed="collapsed"
            :items="projectLinks"
            orientation="vertical"
            tooltip
            :ui="{ linkTrailingBadge: 'tabular-nums' }"
          >
            <template #project-leading="{ item }">
              <span class="grid size-5 shrink-0 place-items-center"
                ><span class="size-2.5 rounded-sm" :class="(item as { dot: string }).dot"
              /></span>
            </template>
          </UNavigationMenu>
        </template>
      </template>

      <template #footer="{ collapsed }">
        <div class="flex w-full flex-col gap-1">
          <UNavigationMenu
            v-if="adminLinks.length"
            :collapsed="collapsed"
            :items="adminLinks"
            orientation="vertical"
            tooltip
          />
          <UDropdownMenu
            :items="accountItems"
            :content="{ align: 'center', collisionPadding: 12 }"
            :ui="{ content: collapsed ? 'w-52' : 'w-(--reka-dropdown-menu-trigger-width)' }"
          >
            <UButton
              color="neutral"
              variant="ghost"
              block
              :square="collapsed"
              class="data-[state=open]:bg-elevated"
              :avatar="{ alt: internal ? me.name : 'Amina Kariuki', size: 'sm' }"
              :label="collapsed ? undefined : internal ? me.name : 'Amina Kariuki'"
              :trailing-icon="collapsed ? undefined : 'i-lucide-chevrons-up-down'"
            />
          </UDropdownMenu>
        </div>
      </template>
    </UDashboardSidebar>

    <UDashboardPanel
      :id="`design-${title}`"
      :ui="{ body: 'pb-24 sm:pb-6' }"
      v-bind="props.split ? { defaultSize: 30, minSize: 24, maxSize: 40, resizable: true } : {}"
    >
      <template #header>
        <UDashboardNavbar :title="title" :toggle="false">
          <template #leading>
            <UDashboardSidebarCollapse />
          </template>
          <template #right>
            <slot name="actions" />
            <USelect
              v-model="role"
              :items="roleItems"
              size="sm"
              class="hidden w-32 shrink-0 border border-dashed border-warning sm:flex"
              aria-label="Prototype role"
              icon="i-lucide-flask-conical"
            />
            <UTooltip v-if="internal" text="Direct messages">
              <UButton
                color="neutral"
                variant="ghost"
                square
                aria-label="Direct messages"
                class="max-sm:size-11 max-sm:justify-center"
              >
                <UChip :show="true" color="primary" inset
                  ><UIcon name="i-lucide-message-circle" class="size-5"
                /></UChip>
              </UButton>
            </UTooltip>
            <UTooltip text="Notifications" :kbds="['g', 'n']">
              <UButton
                color="neutral"
                variant="ghost"
                square
                aria-label="Notifications"
                class="max-sm:size-11 max-sm:justify-center"
                @click="notificationsOpen = true"
              >
                <UChip :text="counts.notifications" :show="true" color="error" size="xl" inset
                  ><UIcon name="i-lucide-bell" class="size-5"
                /></UChip>
              </UButton>
            </UTooltip>
          </template>
        </UDashboardNavbar>
        <slot name="toolbar" />
      </template>
      <template #body>
        <slot />
        <!-- Phones: tab bar -->
        <nav
          class="fixed inset-x-0 bottom-0 z-40 flex min-h-14 border-t border-default bg-default/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden"
          aria-label="Main"
        >
          <NuxtLink
            v-for="t in tabs"
            :key="t.label"
            :to="t.to"
            class="relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] text-muted"
            :class="t.on && 'text-primary'"
          >
            <UChip :text="t.badge" :show="!!t.badge" color="primary" size="lg"
              ><UIcon :name="t.icon" class="size-5"
            /></UChip>
            {{ t.label }}
          </NuxtLink>
          <button
            type="button"
            class="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] text-muted"
            @click="sidebarOpen = true"
          >
            <UIcon name="i-lucide-menu" class="size-5" />More
          </button>
        </nav>
      </template>
    </UDashboardPanel>

    <slot name="detail" />

    <USlideover
      v-model:open="notificationsOpen"
      title="Notifications"
      description="Mentions, replies, assignments and pages"
    >
      <template #body>
        <p class="text-sm text-muted">
          The one place for notifications: the bell in the top bar, on every page and on phones.
        </p>
      </template>
    </USlideover>
    <UDashboardSearch
      :transition="false"
      :groups="[
        {
          id: 'go',
          label: 'Jump to',
          items: [
            { label: 'Home', icon: 'i-lucide-house', to: '/_design/home-agent' },
            { label: 'Settings › Alert channels', icon: 'i-lucide-bell-ring' },
            { label: 'Account › Paging', icon: 'i-lucide-siren' },
          ],
        },
        {
          id: 'new',
          label: 'Create',
          items: [
            { label: 'New ticket', icon: 'i-lucide-life-buoy', kbds: ['c', 't'] },
            { label: 'New task', icon: 'i-lucide-square-check-big', kbds: ['c', 'k'] },
          ],
        },
      ]"
    />
  </UDashboardGroup>
</template>
