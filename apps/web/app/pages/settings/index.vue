<script setup lang="ts">
/** Settings overview: the state of each area at a glance, with a link to change it. */
definePageMeta({ middleware: ['auth', 'admin'] })

type Mail = { transport: 'cloudflare' | 'smtp' | 'none'; from: { value: string } }
const { site } = useSite()
const [{ data: mail }, { data: providers }, { data: settings }, { data: reminders }, { data: captcha }, { data: github }, { data: api }, { data: hooks }, { data: apps }, { data: autos }, { data: ai }, { data: push }] = await Promise.all([
  useFetch<Mail>('/api/settings/mail'),
  useFetch<{ password: boolean; oidc: { name: string } | null }>('/api/auth/providers'),
  useFetch<{ signup: SignupMode }>('/api/settings'),
  useFetch<{ enabled: boolean; hour: number; timeZone: string }>('/api/settings/reminders'),
  useFetch<{ provider: string; active: boolean; problem: string | null }>('/api/settings/captcha'),
  useFetch<{ appId: string; slug: string; problem: string | null; installations: unknown[] }>('/api/settings/github'),
  useFetch<{ enabled: boolean; tokens: unknown[] }>('/api/settings/api'),
  useFetch<{ webhooks: { enabled: boolean; failingSince: string | null; disabledReason: string | null }[] }>('/api/settings/webhooks'),
  useFetch<{ apps: { enabled: boolean; pendingScopes: string[] | null }[] }>('/api/settings/apps'),
  useFetch<{ automations: { enabled: boolean; lastError: string | null }[] }>('/api/settings/automations'),
  useFetch<{ enabled: boolean; problem: string | null; features: Record<string, boolean> }>('/api/settings/ai'),
  useFetch<{ content: 'title' | 'first_line'; transport: { fcm: string | null; apns: string | null; problem: string | null } }>('/api/settings/push'),
])

const signupLabel: Record<SignupMode, string> = {
  invite: 'Invitation only',
  external: 'Anyone can sign up as external',
  viewer: 'Anyone can sign up as a viewer',
  member: 'Anyone can sign up as a member',
}

const rows = computed(() => [
  {
    icon: 'i-lucide-palette',
    title: 'Branding',
    to: '/settings/branding',
    ok: true,
    status: `${site.value.name}${site.value.logoUrl ? ' · logo' : ''} · ${site.value.accent}`,
  },
  {
    icon: 'i-lucide-mail',
    title: 'Email',
    to: '/settings/email',
    ok: !!mail.value && mail.value.transport !== 'none' && !!mail.value.from.value,
    status: !mail.value
      ? 'Unknown'
      : mail.value.transport === 'none' || !mail.value.from.value
        ? 'Not set up — invitations and password resets are only logged'
        : `${mail.value.transport === 'cloudflare' ? 'Cloudflare Email Sending' : 'SMTP'} · from ${mail.value.from.value}`,
  },
  {
    icon: 'i-lucide-key-round',
    title: 'Sign-in',
    to: '/settings/sign-in',
    ok: !!providers.value?.oidc,
    status: providers.value?.oidc
      ? `${providers.value.oidc.name}${providers.value.password ? ' and passwords' : ' only'}`
      : 'Email and password',
  },
  {
    icon: 'i-lucide-shield-check',
    title: 'Bot protection',
    to: '/settings/bot-protection',
    ok: !!captcha.value?.active,
    status: !captcha.value
      ? 'Unknown'
      : captcha.value.active
        ? `${captcha.value.provider === 'turnstile' ? 'Cloudflare Turnstile' : 'Google reCAPTCHA'} on sign-up and visitor forms`
        : captcha.value.provider !== 'none'
          ? `Not active: ${captcha.value.problem}`
          : 'Off — sign-up and visitor forms are not checked',
  },
  {
    icon: 'i-lucide-door-open',
    title: 'Who can sign up',
    to: '/users',
    ok: true,
    status: settings.value ? signupLabel[settings.value.signup] : 'Unknown',
  },
  {
    icon: 'i-lucide-alarm-clock',
    title: 'Due-date reminders',
    to: '/settings/reminders',
    ok: true,
    status: !reminders.value
      ? 'Unknown'
      : reminders.value.enabled
        ? `Every day at ${String(reminders.value.hour).padStart(2, '0')}:00 (${reminders.value.timeZone})`
        : 'Off',
  },
  {
    icon: 'i-lucide-smartphone',
    title: 'Push notifications',
    to: '/settings/push',
    ok: !!push.value?.transport.fcm && !push.value.transport.problem,
    status: !push.value
      ? 'Unknown'
      : push.value.transport.problem
        ? push.value.transport.problem
        : `${push.value.transport.fcm || push.value.transport.apns ? 'Phones get pushes' : 'Only through UnifiedPush: no push relay is set up'} · ${push.value.content === 'title' ? 'title only' : 'title and first line'}`,
  },
  {
    icon: 'i-lucide-github',
    title: 'GitHub',
    to: '/settings/github',
    ok: !!github.value?.appId && !github.value.problem,
    status: !github.value?.appId
      ? 'Not set up — sync project tasks with GitHub issues'
      : github.value.problem
        ? github.value.problem
        : `${github.value.slug} · installed on ${github.value.installations.length} ${github.value.installations.length === 1 ? 'account' : 'accounts'}`,
  },
  {
    icon: 'i-lucide-plug',
    title: 'Launch links',
    to: '/settings/integrations',
    ok: true,
    status: 'Sign in from another app: let other products send their users here',
  },
  {
    icon: 'i-lucide-sparkles',
    title: 'AI',
    to: '/settings/ai',
    ok: !ai.value?.enabled || !ai.value.problem,
    status: !ai.value?.enabled
      ? 'Off'
      : ai.value.problem
        ? ai.value.problem
        : `On: ${Object.entries(ai.value.features).filter(([, on]) => on).map(([k]) => ({ triage: 'triage', summaries: 'summaries', writing: 'writing help' })[k]).join(', ') || 'no features yet'}`,
  },
  {
    icon: 'i-lucide-workflow',
    title: 'Automations',
    to: '/settings/automations',
    ok: !autos.value?.automations.some((a) => a.enabled && a.lastError),
    status: !autos.value?.automations.length
      ? 'None — act on new tickets, comments and tasks by themselves'
      : autos.value.automations.some((a) => a.enabled && a.lastError)
        ? 'An automation failed'
        : `${autos.value.automations.filter((a) => a.enabled).length} on`,
  },
  {
    icon: 'i-lucide-blocks',
    title: 'Apps',
    to: '/settings/apps',
    ok: !apps.value?.apps.some((a) => a.pendingScopes),
    status: !apps.value?.apps.length
      ? 'None — software that works in Tenzi with its own account'
      : apps.value.apps.some((a) => a.pendingScopes)
        ? 'An app wants more access'
        : `${apps.value.apps.filter((a) => a.enabled).length} on`,
  },
  {
    icon: 'i-lucide-webhook',
    title: 'Webhooks',
    to: '/settings/webhooks',
    ok: !hooks.value?.webhooks.some((h) => h.failingSince || h.disabledReason),
    status: !hooks.value?.webhooks.length
      ? 'None — send events to n8n, Zapier or your own code'
      : hooks.value.webhooks.some((h) => h.disabledReason)
        ? 'Tenzi turned a failing webhook off'
        : hooks.value.webhooks.some((h) => h.failingSince)
          ? 'A webhook is failing'
          : `${hooks.value.webhooks.filter((h) => h.enabled).length} on`,
  },
  {
    icon: 'i-lucide-braces',
    title: 'API access',
    to: '/settings/api',
    ok: true,
    status: api.value?.enabled ? `Access tokens allowed · ${api.value.tokens.length} in use` : 'Access tokens turned off',
  },
  {
    icon: 'i-lucide-scroll-text',
    title: 'Audit log',
    to: '/settings/audit-log',
    ok: true,
    status: 'Who changed settings, people and apps, and every sign-in',
  },
  {
    icon: 'i-lucide-archive',
    title: 'Export data',
    to: '/settings/export',
    ok: true,
    status: 'Download everything in the workspace as a ZIP file',
  },
])
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-lg font-semibold text-highlighted">Overview</h1>
      <p class="text-sm text-muted">Settings saved here apply right away. Values set through environment variables take precedence and are shown as locked.</p>
    </div>
    <ul class="divide-y divide-default rounded-lg border border-default">
      <li v-for="row in rows" :key="row.title">
        <NuxtLink :to="row.to" class="flex items-center gap-4 px-4 py-3.5 transition hover:bg-elevated/50">
          <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-elevated">
            <UIcon :name="row.icon" class="size-5 text-muted" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-highlighted">{{ row.title }}</p>
            <p class="truncate text-sm" :class="row.ok ? 'text-muted' : 'text-warning'">{{ row.status }}</p>
          </div>
          <UIcon name="i-lucide-chevron-right" class="size-4 text-dimmed" />
        </NuxtLink>
      </li>
    </ul>
  </div>
</template>
