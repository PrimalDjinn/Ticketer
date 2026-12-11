<script setup lang="ts">
import type { NavigationMenuItem, DropdownMenuItem } from '@nuxt/ui'
import { useDebounceFn, useEventListener } from '@vueuse/core'

/**
 * The signed-in shell (design/ux/decisions.md, package 1):
 *  - the team: Home and the work queues, then Operations, then Projects (collapsible, at most six, alphabetical);
 *    People and Settings (admins) sit in the footer with the account menu;
 *  - people outside the team: Home, My tickets and Status;
 *  - Search and New at the top; notifications and direct messages in each page's top bar (AppNavbar).
 */
const { clear } = useUserSession()
const { user, internal, staff, admin } = useAccess()
// Shared state from someone who signed out in this tab (without a reload) is cleared before anything renders.
const personal = usePersonalStateOwner()
personal.claim()
const { refresh: refreshNotifications } = useNotificationFeed()
const notificationsOpen = useState('notifications-open', () => false)
const colorMode = useColorMode()
const { active: projects, refresh: refreshProjects } = useProjects()
useProjectsFeed()
await refreshProjects()
const newProjectOpen = ref(false)
function openNewProject(): void {
  newProjectOpen.value = true
}
function openNotifications(): void {
  notificationsOpen.value = true
}
// Open/unread chats for the sidebar badge (team only; kept live by the composable).
const { stats: inbox } = useSupportInbox()

// Monitors that are down, and pages nobody has acknowledged: badges under Operations (the team only). Pages change in
// realtime; monitors are checked every minute or more, so the count also follows on a timer and when the tab is back.
const ops = useOperationsCounts()
async function refreshOps() {
  if (!internal.value) {
    ops.value = { down: 0, pages: 0 }
    return
  }
  ops.value = await $fetch<{ down: number; pages: number }>('/api/me/operations').catch(() => ops.value)
}
// A burst of page updates (escalations, deliveries) is one refresh.
const refreshOpsSoon = useDebounceFn(refreshOps, 500)
onRealtime('page.updated', refreshOpsSoon)
onRealtimeResync(refreshOps)
useEventListener(import.meta.client ? document : undefined, 'visibilitychange', () => document.visibilityState === 'visible' && refreshOps())
onMounted(() => {
  refreshOps()
  const timer = setInterval(refreshOps, 60_000)
  onBeforeUnmount(() => clearInterval(timer))
})

// Hosted service only: Settings > Plan exists. A cheap flag from the workspace settings (not the plan's usage summary),
// asked once per admin when the shell mounts.
const managed = useState<boolean>('shell-plan-managed', () => false)
async function refreshPlan() {
  managed.value = admin.value ? !!(await $fetch<{ managed: boolean }>('/api/settings').catch(() => null))?.managed : false
}
onMounted(refreshPlan)

// Someone else signed in while the shell stayed mounted (the desktop and mobile apps can switch accounts): start over.
watch(
  () => user.value ? `${user.value.id}:${user.value.role}` : null,
  (id, before) => {
    if (id === before || !personal.claim()) return
    searchTerm.value = ''
    refreshNotifications()
    refreshOps()
    refreshProjects()
    refreshPlan()
  },
)

const route = useRoute()
const path = computed(() => route.path)
const under = (prefix: string) => path.value === prefix || path.value.startsWith(`${prefix}/`)
const access = computed(() => ({ internal: internal.value, staff: staff.value, admin: admin.value, managed: managed.value }))

// --- sidebar ------------------------------------------------------------------------------------------------------
const mainLinks = computed<NavigationMenuItem[]>(() =>
  internal.value
    ? [
        { label: 'Home', icon: 'i-lucide-house', to: '/', active: path.value === '/' },
        {
          label: 'Chats',
          icon: 'i-lucide-messages-square',
          to: '/conversations',
          active: under('/conversations'),
          badge: inbox.value.unread
            ? { label: `${inbox.value.unread} new`, color: 'primary' as const, variant: 'subtle' as const }
            : inbox.value.open
              ? String(inbox.value.open)
              : undefined,
        },
        { label: 'Tickets', icon: 'i-lucide-life-buoy', to: '/tickets', active: under('/tickets') },
        { label: 'My tasks', icon: 'i-lucide-circle-check-big', to: '/my-tasks', active: path.value === '/my-tasks' },
      ]
    : [
        { label: 'Home', icon: 'i-lucide-house', to: '/', active: path.value === '/' },
        { label: 'My tickets', icon: 'i-lucide-life-buoy', to: '/tickets', active: under('/tickets') },
        { label: 'Status', icon: 'i-lucide-activity', to: '/issues', active: under('/issues') },
      ],
)

const opsLinks = computed<NavigationMenuItem[]>(() => [
  {
    label: 'Monitoring',
    icon: 'i-lucide-activity',
    to: '/monitoring',
    active: under('/monitoring'),
    badge: ops.value.down ? { label: `${ops.value.down} down`, color: 'error' as const, variant: 'subtle' as const } : undefined,
  },
  {
    label: 'Paging',
    icon: 'i-lucide-siren',
    to: '/paging',
    active: under('/paging'),
    // Open pages nobody has acknowledged; no badge at zero.
    badge: ops.value.pages
      ? { label: String(ops.value.pages), 'aria-label': `${ops.value.pages} unacknowledged page${ops.value.pages === 1 ? '' : 's'}`, color: 'error' as const, variant: 'solid' as const }
      : undefined,
  },
  { label: 'Status page', icon: 'i-lucide-globe', to: '/issues', active: under('/issues') },
])

// Projects: alphabetical, at most six, plus the one you're in. Collapsing hides the list but keeps the project you're
// in and All projects. Open or collapsed is remembered per person on this device.
const PROJECT_CAP = 6
// A cookie, so the server renders it as it is (no flash): the ids of the people on this device who collapsed it.
const collapsedFor = useCookie<string[]>('tenzi-projects-collapsed', {
  default: () => [],
  maxAge: 60 * 60 * 24 * 365,
  sameSite: 'lax',
  path: useSitePaths().cookiePath,
})
const projectsOpen = computed({
  get: () => !(user.value && Array.isArray(collapsedFor.value) && collapsedFor.value.includes(user.value.id)),
  set: (open: boolean) => {
    const id = user.value?.id
    if (!id) return
    const others = (Array.isArray(collapsedFor.value) ? collapsedFor.value : []).filter((x) => x !== id)
    // At most ten people per device.
    collapsedFor.value = open ? others : [id, ...others].slice(0, 10)
  },
})
const sortedProjects = computed(() => [...projects.value].sort((a, b) => a.name.localeCompare(b.name)))
const currentKey = computed(() => (path.value.startsWith('/projects/') ? String(route.params.key ?? '').toUpperCase() : ''))
const shownProjects = computed(() => {
  const current = sortedProjects.value.find((p) => p.key === currentKey.value)
  if (!projectsOpen.value) return current ? [current] : []
  const first = sortedProjects.value.slice(0, PROJECT_CAP)
  return current && !first.includes(current) ? [...first, current] : first
})
const projectLinks = computed<NavigationMenuItem[]>(() =>
  shownProjects.value.map((p) => ({
    label: p.name,
    to: `/projects/${p.key}`,
    active: currentKey.value === p.key,
    badge: p.openCount ? String(p.openCount) : undefined,
    slot: 'project' as const,
    project: p,
  })),
)
const allProjectsLink = computed<NavigationMenuItem[]>(() => [
  { label: `All projects (${projects.value.length})`, icon: 'i-lucide-folder-kanban', to: '/projects', active: path.value === '/projects' },
])

const adminLinks = computed<NavigationMenuItem[]>(() =>
  admin.value
    ? [
        { label: 'People', icon: 'i-lucide-users', to: '/users', active: path.value === '/users' },
        { label: 'Settings', icon: 'i-lucide-settings', to: '/settings', active: under('/settings') },
      ]
    : [],
)

// --- New ---------------------------------------------------------------------------------------------------------
const createItems = computed<DropdownMenuItem[][]>(() => [
  [
    { label: 'Ticket', icon: 'i-lucide-life-buoy', to: '/tickets/new' },
    ...(staff.value
      ? [
          {
            label: 'Task',
            icon: 'i-lucide-square-check-big',
            disabled: !projects.value.length,
            children: sortedProjects.value.map((p) => ({ label: p.name, suffix: p.key, to: `/projects/${p.key}?new=1` })),
          },
          { label: 'Project', icon: 'i-lucide-folder-plus', onSelect: openNewProject },
        ]
      : []),
  ],
  ...(admin.value
    ? [
        [
          { label: 'Monitor', icon: 'i-lucide-activity', to: '/monitoring?new=1' },
          { label: 'Invite people', icon: 'i-lucide-user-plus', to: '/users?new=1' },
        ],
      ]
    : []),
])

// --- command palette (Ctrl/Cmd+K) ---------------------------------------------------------------------------------
// Places and actions, then tickets, tasks and chats found as you type.
const searchTerm = ref('')
const { groups: contentGroups, loading: searching } = usePaletteSearch(searchTerm)
const navigationGroups = computed(() => [
  { id: 'go', label: 'Go to', items: [...placesFor(access.value), { label: 'Notifications', icon: 'i-lucide-bell', kbds: ['g', 'n'], aliases: 'updates mentions unread', onSelect: openNotifications }] },
  ...(internal.value && projects.value.length
    ? [{ id: 'projects', label: 'Projects', items: sortedProjects.value.map((p) => ({ label: p.name, suffix: p.key, icon: 'i-lucide-folder', to: `/projects/${p.key}` })) }]
    : []),
  {
    id: 'actions',
    label: 'Create',
    items: [
      { label: internal.value ? 'New ticket' : 'Report an issue', icon: 'i-lucide-square-pen', to: '/tickets/new', aliases: 'report an issue open new ticket' },
      ...(staff.value && projects.value.length
        ? [
            {
              label: 'New task',
              icon: 'i-lucide-square-check-big',
              aliases: 'add task todo',
              placeholder: 'In which project?',
              children: sortedProjects.value.map((p) => ({ label: p.name, suffix: p.key, icon: 'i-lucide-folder', to: `/projects/${p.key}?new=1` })),
            },
          ]
        : []),
      ...(staff.value ? [{ label: 'New project', icon: 'i-lucide-folder-plus', onSelect: openNewProject }] : []),
      ...(admin.value
        ? [
            { label: 'Add monitor', icon: 'i-lucide-activity', to: '/monitoring?new=1' },
            { label: 'Invite people', icon: 'i-lucide-user-plus', to: '/users?new=1', aliases: 'members invite' },
          ]
        : []),
    ],
  },
  ...(internal.value ? [{ id: 'settings', label: admin.value ? 'Settings' : 'Monitoring', items: settingsFor(access.value) }] : []),
  { id: 'account', label: 'Your account', items: accountFor(access.value) },
])
// Found items follow the pages and actions, except a group whose first item is an exact reference ("WEB-12",
// "#3Z5PD85W"), which goes first so Enter opens it.
const searchGroups = computed(() => {
  const exact = contentGroups.value.filter((g) => g.exact)
  const rest = contentGroups.value.filter((g) => !g.exact)
  return [...exact, ...navigationGroups.value, ...rest]
})
// Old names and providers find places too ("members", "conversations", "slack").
const paletteFuse = { fuseOptions: { keys: ['label', 'suffix', 'aliases'] } }

// G then a letter: go somewhere without the mouse (shown in the palette).
defineShortcuts({
  'g-h': () => navigateTo('/'),
  'g-t': () => navigateTo('/tickets'),
  'g-n': openNotifications,
  'g-c': () => internal.value && navigateTo('/conversations'),
  'g-m': () => internal.value && navigateTo('/my-tasks'),
  'g-s': () => admin.value && navigateTo('/settings'),
})

// --- account menu ------------------------------------------------------------------------------------------------
const accountItems = computed<DropdownMenuItem[][]>(() => [
  [{ type: 'label', label: user.value?.email ?? '' }, { type: 'label', label: user.value ? roleMeta[user.value.role].label : '', icon: user.value ? roleMeta[user.value.role].icon : undefined }],
  [
    // Account, and straight to its most used parts (anchors on the Account page).
    { label: 'Account', icon: 'i-lucide-user-cog', to: '/account#profile' },
    { label: 'Notification preferences', icon: 'i-lucide-bell', to: '/account#notifications' },
    ...(internal.value ? [{ label: 'Personal paging', icon: 'i-lucide-siren', to: '/account#paging' }] : []),
    { label: 'Two-factor sign-in', icon: 'i-lucide-shield', to: '/account#security' },
    // The desktop and mobile apps: other servers, and app updates.
    ...(__NATIVE__ ? [{ label: 'Switch server', icon: 'i-lucide-server', to: '/native/connect' }] : []),
    {
      label: colorMode.value === 'dark' ? 'Light mode' : 'Dark mode',
      icon: colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon',
      onSelect: () => (colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'),
    },
  ],
  [{ label: 'Sign out', icon: 'i-lucide-log-out', onSelect: signOut }],
])

const push = usePush()
onMounted(() => push.refresh().catch(() => {}))

async function signOut() {
  // Stop push to this browser first, so the next person using it doesn't get this account's notifications.
  if (push.subscribed.value) await push.disable().catch(() => {})
  await $fetch('/api/auth/logout', { method: 'POST' })
  await clear()
  clearPersonalState()
  personal.release()
  managed.value = false
  await navigateTo('/auth/login')
}

// A toast whenever an issue is made public.
useNewPublicIssueToasts()

// The sidebar's size and state are kept in a cookie: keep it with this site when others share the host.
const sidebarCookie = { path: useSitePaths().cookiePath, sameSite: 'lax' as const }
// Phones and tablets (the sidebar is a drawer there): rows at least 44 px tall to tap.
const navUi = { linkTrailingBadge: 'tabular-nums', link: 'max-lg:min-h-11' }
</script>

<template>
  <UDashboardGroup unit="rem" :storage-options="sidebarCookie">
    <UDashboardSidebar collapsible resizable class="bg-muted" :ui="{ footer: 'lg:border-t lg:border-default' }">
      <template #header="{ collapsed }">
        <NuxtLink to="/" class="flex min-w-0 items-center px-1 font-semibold text-highlighted">
          <BrandMark :hide-name="collapsed" />
        </NuxtLink>
      </template>

      <template #default="{ collapsed }">
        <div class="flex items-center gap-1.5" :class="collapsed && 'flex-col'">
          <!-- No Ctrl K hint here: it doesn't fit beside New. The palette and the docs show it; the tooltip too. -->
          <UTooltip text="Search or jump to" :kbds="['meta', 'k']" :disabled="collapsed">
            <UDashboardSearchButton :collapsed="collapsed" :kbds="[]" class="min-w-0 bg-transparent ring-default max-lg:min-h-11" :class="!collapsed && 'flex-1'" />
          </UTooltip>
          <UDropdownMenu v-if="internal" :items="createItems" :content="{ align: 'end' }">
            <!-- Neutral: each page's own main action is the one accent in view. -->
            <UButton icon="i-lucide-plus" :label="collapsed ? undefined : 'New'" :square="collapsed" color="neutral" variant="outline" aria-label="New" class="max-lg:min-h-11" />
          </UDropdownMenu>
        </div>
        <UButton
          v-if="!internal"
          to="/tickets/new"
          icon="i-lucide-square-pen"
          :label="collapsed ? undefined : 'Report an issue'"
          :square="collapsed"
          color="neutral"
          variant="outline"
          block
          aria-label="Report an issue"
          class="max-lg:min-h-11"
        />

        <UNavigationMenu :collapsed="collapsed" :items="mainLinks" orientation="vertical" tooltip :ui="navUi" aria-label="Main" />

        <template v-if="internal">
          <p v-if="!collapsed" class="mt-2 px-2.5 text-xs font-medium text-dimmed">Operations</p>
          <UNavigationMenu :collapsed="collapsed" :items="opsLinks" orientation="vertical" tooltip :ui="navUi" aria-label="Operations" />

          <div class="mt-2 flex items-center justify-between px-2.5" :class="collapsed && 'hidden'">
            <button
              type="button"
              class="flex items-center gap-1 rounded text-xs font-medium text-dimmed hover:text-muted focus-visible:outline-2 focus-visible:outline-primary max-lg:min-h-11"
              :aria-expanded="projectsOpen"
              aria-controls="sidebar-projects"
              @click="projectsOpen = !projectsOpen"
            >
              Projects
              <UIcon :name="projectsOpen ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="size-3.5" />
            </button>
            <UTooltip v-if="staff" text="New project">
              <UButton icon="i-lucide-plus" size="xs" color="neutral" variant="ghost" aria-label="New project" class="max-lg:size-11 max-lg:justify-center" @click="newProjectOpen = true" />
            </UTooltip>
          </div>
          <UNavigationMenu
            id="sidebar-projects"
            :collapsed="collapsed"
            :items="[...projectLinks, ...allProjectsLink]"
            orientation="vertical"
            tooltip
            :ui="navUi"
            aria-label="Projects"
          >
            <template #project-leading="{ item }">
              <span class="grid size-5 shrink-0 place-items-center">
                <span class="size-2.5 rounded-sm" :class="color((item as { project: ProjectDTO }).project.color).dot" />
              </span>
            </template>
          </UNavigationMenu>
        </template>
      </template>

      <template #footer="{ collapsed }">
        <div class="flex w-full min-w-0 flex-col gap-1">
          <UNavigationMenu v-if="adminLinks.length" :collapsed="collapsed" :items="adminLinks" orientation="vertical" tooltip :ui="navUi" aria-label="Administration" />
          <UDropdownMenu :items="accountItems" :content="{ align: 'center', collisionPadding: 12 }" :ui="{ content: collapsed ? 'w-48' : 'w-(--reka-dropdown-menu-trigger-width)' }">
            <UButton
              color="neutral"
              variant="ghost"
              block
              :square="collapsed"
              class="data-[state=open]:bg-elevated max-lg:min-h-11"
              :avatar="{ src: user?.avatarUrl ?? undefined, alt: user?.name ?? '?', text: initials(user?.name ?? '?'), size: 'sm' }"
              :label="collapsed ? undefined : user?.name"
              :trailing-icon="collapsed ? undefined : 'i-lucide-chevrons-up-down'"
              :aria-label="`Account menu for ${user?.name ?? 'you'}`"
            />
          </UDropdownMenu>
        </div>
      </template>
    </UDashboardSidebar>

    <slot />
    <USlideover v-model:open="notificationsOpen" title="Notifications" :description="internal ? 'Mentions, replies, assignments and ticket updates' : 'Replies and updates on your tickets and chats'">
      <template #body>
        <NotificationList @navigate="notificationsOpen = false" />
      </template>
    </USlideover>

    <UDashboardSearch
      v-model:search-term="searchTerm"
      :groups="searchGroups"
      :loading="searching"
      :fuse="paletteFuse"
      :transition="false"
      :placeholder="internal ? 'Search or jump to: tickets, tasks, chats, projects, settings…' : 'Search your tickets and public issues, or jump to a page…'"
    >
      <template #ticket-trailing="{ item }">
        <UBadge v-if="item.status" :label="statusMeta[item.status as TicketStatus].label" :color="statusMeta[item.status as TicketStatus].color" variant="subtle" size="sm" />
      </template>
    </UDashboardSearch>
    <NewProjectModal v-model:open="newProjectOpen" />
    <ProjectCloseLinkedModal v-if="internal" />
  </UDashboardGroup>
</template>
