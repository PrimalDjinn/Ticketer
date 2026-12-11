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
      to: '/monitoring?tab=pages',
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

/** Settings sections (admins), and the team's read-only alert channels. */
export function settingsFor(a: DestinationAccess): Destination[] {
  if (!a.internal) return []
  const channels: Destination = {
    id: 'alert-channels',
    label: 'Alert channels',
    icon: 'i-lucide-bell-ring',
    to: '/monitoring?tab=channels',
    suffix: 'Monitoring',
    aliases: 'slack telegram discord teams mattermost ntfy whatsapp sms email apprise webhook alerts notify',
  }
  if (!a.admin) return [channels]
  const s = (id: string, label: string, icon: string, aliases?: string, to = `/settings/${id}`): Destination => ({
    id: `settings-${id}`,
    label,
    icon,
    to,
    suffix: 'Settings',
    aliases,
  })
  return [
    ...(a.managed ? [s('plan', 'Plan', 'i-lucide-gauge', 'billing usage seats limits subscription')] : []),
    s('branding', 'Branding', 'i-lucide-palette', 'logo colour color accent name'),
    s('email', 'Email', 'i-lucide-mail', 'smtp mail sender outgoing'),
    s('push', 'Push notifications', 'i-lucide-smartphone', 'fcm apns unifiedpush relay phone apps'),
    {
      id: 'settings-sign-up',
      label: 'Who can sign up',
      icon: 'i-lucide-door-open',
      to: '/users',
      suffix: 'People',
      aliases: 'registration signup invitation only',
    },
    s('sign-in', 'Sign-in', 'i-lucide-key-round', 'sso oidc single sign-on password two-factor 2fa passkeys'),
    s('bot-protection', 'Bot protection', 'i-lucide-shield-check', 'captcha turnstile recaptcha spam'),
    s('audit-log', 'Audit log', 'i-lucide-scroll-text', 'history activity who changed'),
    s('ai', 'AI', 'i-lucide-sparkles', 'openai anthropic llm triage summaries writing'),
    s('automations', 'Automations', 'i-lucide-workflow', 'rules workflows triggers'),
    s('reminders', 'Due-date reminders', 'i-lucide-alarm-clock', 'reminders due dates daily'),
    channels,
    {
      id: 'settings-paging',
      label: 'Paging settings',
      icon: 'i-lucide-settings-2',
      to: '/monitoring?tab=paging',
      suffix: 'Monitoring',
      aliases: 'escalation heartbeat on-call limits reminders',
    },
    s('apps', 'Apps', 'i-lucide-blocks', 'extensions bots agents'),
    s(
      'integrations',
      'Launch links',
      'i-lucide-plug',
      'integrations sign in from another app login links signed links prefill sso',
    ),
    s('webhooks', 'Webhooks', 'i-lucide-webhook', 'n8n zapier events'),
    s('api', 'API access', 'i-lucide-braces', 'api tokens mcp keys'),
    s('github', 'GitHub', 'i-lucide-github', 'issues sync repositories'),
    s('export', 'Export data', 'i-lucide-archive', 'backup download zip'),
  ]
}

/** Sections of the Account page (anchors in pages/account.vue and components/account/). */
export function accountFor(a: DestinationAccess): Destination[] {
  const s = (id: string, label: string, icon: string, aliases?: string): Destination => ({
    id: `account-${id}`,
    label,
    icon,
    to: id === 'profile' ? '/account' : `/account#${id}`,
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
