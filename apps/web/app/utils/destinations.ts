/**
 * Every place in the app a person can jump to, by role: the command palette lists them, with the words people search
 * by (old names, providers, synonyms). One list, so the palette, the sidebar and Settings agree on names. See
 * design/ux/decisions.md (package 1) and DESIGN.md.
 *
 * Only places the person may open are returned: people outside the team get theirs, never the team's.
 */
export interface Destination {
  id: string
  label: string
  icon: string
  to: string
  /** Shown after the label in the palette, e.g. "Settings". */
  suffix?: string
  /** Extra words that find it in the palette. */
  aliases?: string
  /** Keyboard shortcut, shown in the palette (handled by the default layout). */
  kbds?: string[]
}

export interface DestinationAccess {
  internal: boolean
  staff: boolean
  admin: boolean
  /** Hosted service: the workspace has a plan (Settings > Plan). */
  managed?: boolean
}

export function placesFor(a: DestinationAccess): Destination[] {
  if (!a.internal) {
    return [
      { id: 'home', label: 'Home', icon: 'i-lucide-house', to: '/', kbds: ['g', 'h'] },
      {
        id: 'my-tickets',
        label: 'My tickets',
        icon: 'i-lucide-life-buoy',
        to: '/tickets',
        aliases: 'requests issues',
        kbds: ['g', 't'],
      },
      {
        id: 'status',
        label: 'Status',
        icon: 'i-lucide-activity',
        to: '/issues',
        aliases: 'public issues known issues outages',
      },
    ]
  }
  return [
    {
      id: 'home',
      label: 'Home',
      icon: 'i-lucide-house',
      to: '/',
      aliases: 'dashboard queue needs you',
      kbds: ['g', 'h'],
    },
    {
      id: 'chats',
      label: 'Chats',
      icon: 'i-lucide-messages-square',
      to: '/conversations',
      aliases: 'customer chats conversations inbox support messages',
      kbds: ['g', 'c'],
    },
    {
      id: 'tickets',
      label: 'Tickets',
      icon: 'i-lucide-life-buoy',
      to: '/tickets',
      aliases: 'requests issues',
      kbds: ['g', 't'],
    },
    {
      id: 'my-tasks',
      label: 'My tasks',
      icon: 'i-lucide-circle-check-big',
      to: '/my-tasks',
      aliases: 'assigned todo due',
      kbds: ['g', 'm'],
    },
    {
      id: 'monitoring',
      label: 'Monitoring',
      icon: 'i-lucide-activity',
      to: '/monitoring',
      aliases: 'monitors uptime checks services down',
    },
    {
      id: 'paging',
      label: 'Paging',
      icon: 'i-lucide-siren',
      to: '/paging',
      aliases: 'pages incidents on-call alerts acknowledge',
    },
    {
      id: 'status-page',
      label: 'Status page',
      icon: 'i-lucide-globe',
      to: '/issues',
      aliases: 'public issues known issues status',
    },
    {
      id: 'projects',
      label: 'All projects',
      icon: 'i-lucide-folder-kanban',
      to: '/projects',
      aliases: 'projects boards',
    },
    ...(a.admin
      ? [
          {
            id: 'people',
            label: 'People',
            icon: 'i-lucide-users',
            to: '/users',
            aliases: 'members users team invite roles external customers',
          },
          {
            id: 'settings',
            label: 'Settings',
            icon: 'i-lucide-settings',
            to: '/settings',
            aliases: 'admin configuration',
            kbds: ['g', 's'],
          },
        ]
      : []),
  ]
}

/** The groups of Settings, in their order (design/ux/decisions.md, decision 4). */
export const SETTINGS_GROUPS = [
  'Plan & usage',
  'Workspace',
  'People & access',
  'Security',
  'Support',
  'Projects',
  'Monitoring & paging',
  'Integrations',
  'Data',
] as const
export type SettingsGroup = (typeof SETTINGS_GROUPS)[number]

/** A Settings section: its place in the menu and on the overview, and how the palette finds it. */
export interface SettingsSection extends Destination {
  /** The id the overview's status uses, without the `settings-` prefix. */
  key: string
  group: SettingsGroup
  /** What it's for, on the overview when its status says nothing. */
  description: string
}

/**
 * Every Settings section (admins), in menu order. The menu (pages/settings.vue), the overview (pages/settings/index.vue)
 * and the command palette all come from here, so they can't disagree. People is listed under People & access but is
 * its own page.
 */
export function settingsSections(a: DestinationAccess): SettingsSection[] {
  if (!a.admin) return []
  const s = (
    key: string,
    group: SettingsGroup,
    label: string,
    icon: string,
    description: string,
    aliases: string,
    to = `/settings/${key}`,
  ): SettingsSection => ({
    id: `settings-${key}`,
    key,
    group,
    label,
    icon,
    to,
    suffix: 'Settings',
    description,
    aliases,
  })
  return [
    ...(a.managed
      ? [
          s(
            'plan',
            'Plan & usage',
            'Plan',
            'i-lucide-gauge',
            'Your plan and how much of each limit is used',
            'billing usage seats limits subscription',
          ),
        ]
      : []),
    s(
      'branding',
      'Workspace',
      'Branding',
      'i-lucide-palette',
      'Name, logo and accent colour',
      'logo colour color accent name',
    ),
    s(
      'email',
      'Workspace',
      'Email',
      'i-lucide-mail',
      'Outgoing email for invitations, password resets and notifications',
      'smtp mail sender outgoing',
    ),
    s(
      'push',
      'Workspace',
      'Push notifications',
      'i-lucide-smartphone',
      'Pushes to the desktop and mobile apps',
      'fcm apns unifiedpush relay phone apps',
    ),
    {
      ...s(
        'people',
        'People & access',
        'People',
        'i-lucide-users',
        'Everyone with an account, their roles and invitations',
        'members users team invite roles',
        '/users',
      ),
      suffix: 'People & access',
    },
    s(
      'sign-up',
      'People & access',
      'Who can sign up',
      'i-lucide-door-open',
      'Invitation only, or anyone, as which role',
      'registration signup invitation only',
    ),
    s(
      'sign-in',
      'People & access',
      'Sign-in',
      'i-lucide-key-round',
      'Passwords, single sign-on and two-factor sign-in',
      'sso oidc single sign-on password two-factor 2fa passkeys',
    ),
    s(
      'bot-protection',
      'Security',
      'Bot protection',
      'i-lucide-shield-check',
      'A check on sign-up and visitors’ tickets and chats',
      'captcha turnstile recaptcha spam',
    ),
    s(
      'audit-log',
      'Security',
      'Audit log',
      'i-lucide-scroll-text',
      'Who changed settings, people and apps, and every sign-in',
      'history activity who changed',
    ),
    s(
      'ai',
      'Support',
      'AI',
      'i-lucide-sparkles',
      'Triage, summaries and writing help',
      'openai anthropic llm triage summaries writing',
    ),
    s(
      'automations',
      'Support',
      'Automations',
      'i-lucide-workflow',
      'Act on new tickets, comments and tasks by themselves',
      'rules workflows triggers',
    ),
    s(
      'reminders',
      'Projects',
      'Due-date reminders',
      'i-lucide-alarm-clock',
      'A daily reminder about tasks that are due',
      'reminders due dates daily',
    ),
    s(
      'alert-channels',
      'Monitoring & paging',
      'Alert channels',
      'i-lucide-bell-ring',
      'Where monitor alerts and urgent-ticket pages go',
      'slack telegram discord teams mattermost ntfy whatsapp sms email apprise webhook alerts notify',
    ),
    s(
      'paging',
      'Monitoring & paging',
      'Paging settings',
      'i-lucide-settings-2',
      'Limits, heartbeat, reminders and escalation',
      'escalation heartbeat on-call limits reminders',
    ),
    s(
      'apps',
      'Integrations',
      'Apps',
      'i-lucide-blocks',
      'Software that works in Tenzi with its own account',
      'extensions bots agents',
    ),
    s(
      'integrations',
      'Integrations',
      'Launch links',
      'i-lucide-plug',
      'Sign in from another app: let other products send their users here',
      'integrations sign in from another app login links signed links prefill sso',
    ),
    s(
      'webhooks',
      'Integrations',
      'Webhooks',
      'i-lucide-webhook',
      'Send events to n8n, Zapier or your own code',
      'n8n zapier events',
    ),
    s(
      'api',
      'Integrations',
      'API access',
      'i-lucide-braces',
      'Access tokens for scripts and other tools',
      'api tokens mcp keys',
    ),
    s(
      'github',
      'Integrations',
      'GitHub',
      'i-lucide-github',
      'Sync project tasks with GitHub issues',
      'issues sync repositories',
    ),
    s(
      'export',
      'Data',
      'Export data',
      'i-lucide-archive',
      'Download everything in the workspace as a ZIP file',
      'backup download zip',
    ),
  ]
}

/** What the palette lists of Settings: every section for admins; for the rest of the team, where alerts go. */
export function settingsFor(a: DestinationAccess): Destination[] {
  if (!a.internal) return []
  if (a.admin) return settingsSections(a).filter((x) => x.key !== 'people')
  return [
    {
      id: 'alert-channels',
      label: 'Alert channels',
      icon: 'i-lucide-bell-ring',
      to: '/paging#channels',
      suffix: 'Paging',
      aliases: 'slack telegram discord teams mattermost ntfy whatsapp sms email apprise webhook alerts notify',
    },
  ]
}

/** Sections of the Account page (anchors in pages/account.vue and components/account/). */
export function accountFor(a: DestinationAccess): Destination[] {
  const s = (id: string, label: string, icon: string, aliases?: string): Destination => ({
    id: `account-${id}`,
    label,
    icon,
    to: `/account#${id}`,
    suffix: 'Account',
    aliases,
  })
  return [
    s('profile', 'Profile', 'i-lucide-user', 'name username email avatar picture time zone'),
    s('notifications', 'Notification preferences', 'i-lucide-bell', 'push email reminders'),
    ...(a.internal ? [s('paging', 'Personal paging', 'i-lucide-siren', 'telegram ntfy phone on-call')] : []),
    s('security', 'Two-factor sign-in', 'i-lucide-shield', '2fa passkeys recovery codes authenticator'),
    s('devices', 'Signed-in devices', 'i-lucide-monitor-smartphone', 'sessions sign out'),
    ...(a.internal ? [s('tokens', 'Access tokens', 'i-lucide-key', 'api tokens personal')] : []),
    s('password', 'Password', 'i-lucide-lock', 'change password'),
  ]
}
