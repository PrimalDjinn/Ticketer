/**
 * Mock data for the design prototypes (app/design, routes under /_design). Nothing here talks to the server.
 * The prototypes are registered only in development or with TENZI_DESIGN=1 (see nuxt.config.ts), never in production.
 */
export type DesignRole = 'admin' | 'member' | 'viewer' | 'external'

export const designRoles: { value: DesignRole; label: string }[] = [
  { value: 'admin', label: 'Admin' },
  { value: 'member', label: 'Member' },
  { value: 'viewer', label: 'Viewer' },
  { value: 'external', label: 'External' },
]

/** The prototype's role, shared by every prototype page and kept in ?role= so screenshots can pick one. */
export function useDesignRole() {
  const route = useRoute()
  const role = useState<DesignRole>('design-role', () => {
    const q = route.query.role
    return q === 'member' || q === 'viewer' || q === 'external' ? q : 'admin'
  })
  const internal = computed(() => role.value !== 'external')
  const staff = computed(() => role.value === 'admin' || role.value === 'member')
  const admin = computed(() => role.value === 'admin')
  return { role, internal, staff, admin }
}

export const me = { name: 'Jane Mwangi', email: 'jane@example.com' }

/** Alphabetical, as the sidebar shows them (decisions.md: stable order, at most 6, then All projects). */
export const projects = [
  { key: 'ANL', name: 'Analytics', dot: 'bg-rose-500', open: 1 },
  { key: 'WEB', name: 'Website', dot: 'bg-sky-500', open: 3 },
  { key: 'APP', name: 'Mobile app', dot: 'bg-violet-500', open: 2 },
  { key: 'BILL', name: 'Billing', dot: 'bg-amber-500', open: 2 },
  { key: 'OPS', name: 'Infrastructure', dot: 'bg-emerald-500', open: 5 },
  { key: 'MKT', name: 'Marketing site', dot: 'bg-lime-500', open: 0 },
  { key: 'PAY', name: 'Payments', dot: 'bg-cyan-500', open: 4 },
].sort((a, b) => a.name.localeCompare(b.name))

export const counts = {
  chatsUnread: 3,
  chatsUnassigned: 2,
  ticketsOpen: 12,
  myTasks: 5,
  monitorsDown: 1,
  pagesOpen: 1,
  notifications: 4,
}

export type Kind = 'page' | 'chat' | 'ticket' | 'task' | 'mention'
export interface QueueRow {
  kind: Kind
  ref: string
  title: string
  meta: string
  at: string
  urgent?: boolean
  unread?: number
  status?: 'Open' | 'Pending'
}

export const kindMeta: Record<Kind, { icon: string; label: string; tint: string }> = {
  page: { icon: 'i-lucide-siren', label: 'Page', tint: 'bg-error/10 text-error' },
  chat: {
    icon: 'i-lucide-messages-square',
    label: 'Chat',
    tint: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  },
  ticket: { icon: 'i-lucide-life-buoy', label: 'Ticket', tint: 'bg-sky-500/10 text-sky-600 dark:text-sky-400' },
  task: {
    icon: 'i-lucide-square-check-big',
    label: 'Task',
    tint: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  },
  mention: { icon: 'i-lucide-at-sign', label: 'Mention', tint: 'bg-amber-500/12 text-amber-600 dark:text-amber-400' },
}

export const alerts = [
  {
    kind: 'monitor' as const,
    title: 'API is down',
    meta: 'Answered 503 · down for 7 min · 2 people paged',
    action: 'Open monitor',
  },
  {
    kind: 'page' as const,
    title: 'Page: Checkout failing for card payments',
    meta: 'Paged the on-call team 4 min ago · nobody has acknowledged',
    action: 'Acknowledge',
  },
]

export const needsYou: QueueRow[] = [
  {
    kind: 'chat',
    ref: 'Chat',
    title: 'Refund for a double charge',
    meta: 'Amina K. · assigned to you · last message 6 min ago',
    at: '6m',
    unread: 2,
    urgent: true,
  },
  {
    kind: 'ticket',
    ref: '#ZREXCZ4J',
    title: 'Cannot log in after password reset',
    meta: 'Urgent · assigned to you',
    at: '12m',
    urgent: true,
    status: 'Open',
  },
  {
    kind: 'mention',
    ref: '@',
    title: 'Peter: “@jane can you confirm the VAT fix?”',
    meta: 'BILL-4 · Invoice PDF missing VAT number',
    at: '25m',
  },
  {
    kind: 'task',
    ref: 'WEB-1',
    title: 'Fix checkout button on Safari',
    meta: 'Overdue since yesterday',
    at: '1d',
    urgent: true,
  },
  {
    kind: 'ticket',
    ref: '#57X4NVXR',
    title: 'Export to CSV times out',
    meta: 'Assigned to you · updated 1 h ago',
    at: '1h',
    status: 'Open',
  },
  { kind: 'task', ref: 'APP-1', title: 'Push notifications arrive late on Android', meta: 'Due today', at: '3h' },
]

/** Unassigned work, oldest first: chats, then tickets (decisions.md: side by side with Needs you). */
export const upForGrabs: QueueRow[] = [
  {
    kind: 'chat',
    ref: 'Chat',
    title: 'How do I add a second admin?',
    meta: 'Visitor · started 9 min ago',
    at: '9m',
    unread: 3,
  },
  {
    kind: 'chat',
    ref: 'Chat',
    title: 'Is the API down?',
    meta: 'Guest 4f2a1c · started 2 min ago',
    at: '2m',
    unread: 1,
  },
  {
    kind: 'ticket',
    ref: '#V0RKC5SH',
    title: 'Wrong currency on invoice',
    meta: 'Brian O. · opened 40 min ago',
    at: '40m',
    status: 'Open',
  },
  {
    kind: 'ticket',
    ref: '#KA2XTZHR',
    title: 'Feature request: dark mode',
    meta: 'Lucy W. · opened 2 h ago',
    at: '2h',
    status: 'Open',
  },
]

export const waiting: QueueRow[] = [
  {
    kind: 'ticket',
    ref: '#1MC0DAH6',
    title: 'Export broken after update',
    meta: 'Pending · waiting on the reporter for 2 days',
    at: '2d',
    status: 'Pending',
  },
]

export const comingUp: QueueRow[] = [
  { kind: 'task', ref: 'BILL-1', title: 'Invoice PDF missing VAT number', meta: 'Due tomorrow', at: '1d' },
  { kind: 'task', ref: 'WEB-2', title: 'Update pricing page copy', meta: 'Due Monday', at: '3d' },
]

export const teamLoad = [
  { name: 'Jane Mwangi', chats: 2, tickets: 4, overdue: 1, status: 'online' },
  { name: 'Peter Otieno', chats: 1, tickets: 7, overdue: 3, status: 'online' },
  { name: 'Lucy Wanjiru', chats: 0, tickets: 2, overdue: 0, status: 'away' },
  { name: 'Brian Kamau', chats: 3, tickets: 1, overdue: 0, status: 'paged' },
]

export const setupSteps = [
  {
    title: 'Set up email',
    text: 'Invitations and password resets are only logged until you do.',
    to: '/settings/email',
    done: false,
  },
  {
    title: 'Invite your team',
    text: 'Members work on tickets, chats and tasks; viewers only read.',
    to: '/users',
    done: true,
  },
  { title: 'Create a project', text: 'Plan the work that support turns up.', to: '/projects', done: true },
  { title: 'Share your help page', text: 'Customers report issues and chat with you from it.', to: '/', done: false },
  {
    title: 'Add a monitor',
    text: 'Know when a service is down before customers tell you.',
    to: '/monitoring',
    done: false,
  },
  { title: 'Turn on two-factor sign-in', text: 'Protect the admin account.', to: '/account', done: false },
]

export const health = [
  {
    icon: 'i-lucide-mail',
    title: 'Email isn’t set up',
    text: 'Invitations and password resets are only logged.',
    to: '/settings/email',
  },
  {
    icon: 'i-lucide-webhook',
    title: 'A webhook is failing',
    text: 'n8n intake · failing since 09:12',
    to: '/settings/webhooks',
  },
]

/**
 * `state` (decisions.md, review #4): `attention` = something configured is failing, an access request, a plan limit or
 * essential email missing; `optional` = off or not set up, which is fine; `unknown` = its status couldn't be loaded.
 * `aliases` feed the settings search and the palette (old names, providers, synonyms).
 */
export interface SettingsItem {
  label: string
  icon: string
  to: string
  status: string
  state: 'ok' | 'attention' | 'optional' | 'unknown'
  aliases?: string
  moved?: string
}
export const settingsGroups: { label: string; items: SettingsItem[] }[] = [
  {
    label: 'Plan & usage',
    items: [
      {
        label: 'Plan',
        icon: 'i-lucide-gauge',
        to: '/settings/plan',
        status: 'Team · 6 of 10 seats · 2 of 5 monitors',
        state: 'ok',
        aliases: 'billing usage seats limits',
      },
    ],
  },
  {
    label: 'Workspace',
    items: [
      {
        label: 'Branding',
        icon: 'i-lucide-palette',
        to: '/settings/branding',
        status: 'Acme Support · logo · cobalt',
        state: 'ok',
        aliases: 'logo colour color name',
      },
      {
        label: 'Email',
        icon: 'i-lucide-mail',
        to: '/settings/email',
        status: 'Not set up: invitations and password resets are only logged',
        state: 'attention',
        aliases: 'smtp mail sender',
      },
      {
        label: 'Push notifications',
        icon: 'i-lucide-smartphone',
        to: '/settings/push',
        status: 'Off for the phone apps: no push relay',
        state: 'optional',
        aliases: 'fcm apns unifiedpush relay',
      },
    ],
  },
  {
    label: 'People & access',
    items: [
      {
        label: 'People',
        icon: 'i-lucide-users',
        to: '/users',
        status: '6 on the team · 41 outside · 2 invitations pending',
        state: 'ok',
        aliases: 'members users invite roles',
      },
      {
        label: 'Who can sign up',
        icon: 'i-lucide-door-open',
        to: '/settings/sign-up',
        status: 'Invitation only',
        state: 'ok',
        aliases: 'registration signup',
        moved: 'Was a menu on Members',
      },
      {
        label: 'Sign-in',
        icon: 'i-lucide-key-round',
        to: '/settings/sign-in',
        status: 'Email and password · two-factor optional',
        state: 'ok',
        aliases: 'sso oidc single sign-on password two-factor 2fa passkeys',
      },
    ],
  },
  {
    label: 'Security',
    items: [
      {
        label: 'Bot protection',
        icon: 'i-lucide-shield-check',
        to: '/settings/bot-protection',
        status: 'Off',
        state: 'optional',
        aliases: 'captcha turnstile recaptcha spam',
      },
      {
        label: 'Audit log',
        icon: 'i-lucide-scroll-text',
        to: '/settings/audit-log',
        status: 'Who changed settings, people and apps, and every sign-in',
        state: 'ok',
        aliases: 'history activity',
      },
    ],
  },
  {
    label: 'Support',
    items: [
      {
        label: 'AI',
        icon: 'i-lucide-sparkles',
        to: '/settings/ai',
        status: 'On: triage, summaries, writing help',
        state: 'ok',
        aliases: 'openai anthropic llm triage summaries',
      },
      {
        label: 'Automations',
        icon: 'i-lucide-workflow',
        to: '/settings/automations',
        status: '3 on',
        state: 'ok',
        aliases: 'rules workflows',
      },
    ],
  },
  {
    label: 'Projects',
    items: [
      {
        label: 'Due-date reminders',
        icon: 'i-lucide-alarm-clock',
        to: '/settings/reminders',
        status: 'Every day at 08:00 (Africa/Nairobi)',
        state: 'ok',
        aliases: 'reminders due dates',
      },
    ],
  },
  {
    label: 'Monitoring & paging',
    items: [
      {
        label: 'Alert channels',
        icon: 'i-lucide-bell-ring',
        to: '/settings/alert-channels',
        status: 'Slack #ops · Telegram on-call',
        state: 'ok',
        aliases: 'slack telegram discord teams mattermost ntfy whatsapp sms apprise webhook alerts',
        moved: 'Was a tab on Monitoring',
      },
      {
        label: 'Paging settings',
        icon: 'i-lucide-siren',
        to: '/settings/paging',
        status: 'Escalate after 10 min · heartbeat every 5 min',
        state: 'ok',
        aliases: 'on-call escalation heartbeat incidents limits',
        moved: 'Was a tab on Monitoring',
      },
    ],
  },
  {
    label: 'Integrations',
    items: [
      {
        label: 'Apps',
        icon: 'i-lucide-blocks',
        to: '/settings/apps',
        status: 'An app asks for more access',
        state: 'attention',
        aliases: 'extensions bots agents',
      },
      {
        label: 'Launch links',
        icon: 'i-lucide-plug',
        to: '/settings/integrations',
        status: 'Sign in from another app',
        state: 'ok',
        aliases: 'integrations sso login link signed links prefill',
        moved: 'Was “Integrations”',
      },
      {
        label: 'Webhooks',
        icon: 'i-lucide-webhook',
        to: '/settings/webhooks',
        status: 'n8n intake is failing since 09:12',
        state: 'attention',
        aliases: 'n8n zapier events',
      },
      {
        label: 'API access',
        icon: 'i-lucide-braces',
        to: '/settings/api',
        status: 'Access tokens allowed · 4 in use',
        state: 'ok',
        aliases: 'api tokens mcp',
      },
      {
        label: 'GitHub',
        icon: 'i-lucide-github',
        to: '/settings/github',
        status: 'Not set up · syncs project tasks with issues',
        state: 'optional',
        aliases: 'issues sync repositories',
      },
    ],
  },
  {
    label: 'Data',
    items: [
      {
        label: 'Export data',
        icon: 'i-lucide-archive',
        to: '/settings/export',
        status: 'Download everything as a ZIP file',
        state: 'ok',
        aliases: 'backup download zip',
      },
    ],
  },
]

export interface MockTicket {
  id: number
  ref: string
  title: string
  reporter: string
  assignee: string | null
  status: 'Open' | 'Pending' | 'Resolved'
  urgent: boolean
  visibility: 'private' | 'public'
  updated: string
  unread: boolean
  body: string
}
export const tickets: MockTicket[] = [
  {
    id: 1,
    ref: 'ZREXCZ4J',
    title: 'Cannot log in after password reset',
    reporter: 'Amina K.',
    assignee: 'Jane Mwangi',
    status: 'Open',
    urgent: true,
    visibility: 'private',
    updated: '12m',
    unread: true,
    body: 'I reset my password this morning and now the sign-in page says my password is wrong.',
  },
  {
    id: 2,
    ref: '57X4NVXR',
    title: 'Export to CSV times out',
    reporter: 'Brian O.',
    assignee: 'Jane Mwangi',
    status: 'Open',
    urgent: false,
    visibility: 'private',
    updated: '1h',
    unread: true,
    body: 'Exporting more than 5,000 rows times out after a minute.',
  },
  {
    id: 3,
    ref: 'V0RKC5SH',
    title: 'Wrong currency on invoice',
    reporter: 'Brian O.',
    assignee: null,
    status: 'Open',
    urgent: false,
    visibility: 'private',
    updated: '40m',
    unread: false,
    body: 'Invoices show USD although our account is in KES.',
  },
  {
    id: 4,
    ref: 'KA2XTZHR',
    title: 'Feature request: dark mode',
    reporter: 'Lucy W.',
    assignee: null,
    status: 'Open',
    urgent: false,
    visibility: 'public',
    updated: '2h',
    unread: false,
    body: 'Please add a dark mode to the customer portal.',
  },
  {
    id: 5,
    ref: '1MC0DAH6',
    title: 'Export broken after update',
    reporter: 'Guest ypp29z',
    assignee: 'Peter Otieno',
    status: 'Pending',
    urgent: false,
    visibility: 'private',
    updated: '2d',
    unread: false,
    body: 'The CSV export fails with a 500.',
  },
]
