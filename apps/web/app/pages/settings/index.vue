<script setup lang="ts">
/**
 * Settings overview: every section in its group, with one line on its state, what needs attention first, and a search
 * that also knows the words people use (Slack, two-factor, SMTP). States (design/ux/decisions.md, decision 4):
 *  - attention: something set up is failing, an app wants more access, a plan limit, or email (which invitations and
 *    password resets need) isn't set up;
 *  - optional: off or not set up, which is fine (no single sign-on, no push relay, bot protection off, no webhooks…);
 *  - unknown: its state couldn't be loaded;
 *  - ok: everything else.
 */
definePageMeta({ middleware: ['auth', 'admin'] })

type State = 'ok' | 'attention' | 'optional' | 'unknown'
type Mail = { transport: 'cloudflare' | 'smtp' | 'none'; from: { value: string } }
type Hooks = { webhooks: { enabled: boolean; failingSince: string | null; disabledReason: string | null }[] }
type PagingView = { heartbeat: { host: string } | null; heartbeatStatus: { ok: boolean; error: string | null } | null }
const { site } = useSite()
// Each request on its own: one that fails makes its row "Status unknown", not the page.
const opts = { server: false, lazy: true } as const
const settings = useFetch<{ signup: SignupMode; managed: boolean }>('/api/settings', opts)
// The plan is loaded by the Settings page around this one (pages/settings.vue).
const plan = { data: useNuxtData<PlanView>('settings-plan').data }
const mail = useFetch<Mail>('/api/settings/mail', opts)
const providers = useFetch<{ password: boolean; oidc: { name: string } | null }>('/api/auth/providers', opts)
const twoFactor = useFetch<{ required: boolean }>('/api/settings/two-factor', opts)
const reminders = useFetch<{ enabled: boolean; hour: number; timeZone: string }>('/api/settings/reminders', opts)
const captcha = useFetch<{ provider: string; active: boolean; problem: string | null }>('/api/settings/captcha', opts)
const github = useFetch<{ appId: string; slug: string; problem: string | null; installations: unknown[] }>(
  '/api/settings/github',
  opts,
)
const api = useFetch<{ enabled: boolean; tokens: unknown[] }>('/api/settings/api', opts)
const hooks = useFetch<Hooks>('/api/settings/webhooks', opts)
const apps = useFetch<{ apps: { enabled: boolean; pendingScopes: string[] | null }[] }>('/api/settings/apps', opts)
const autos = useFetch<{ automations: { enabled: boolean; lastError: string | null }[] }>(
  '/api/settings/automations',
  opts,
)
const ai = useFetch<{ enabled: boolean; problem: string | null; features: Record<string, boolean> }>(
  '/api/settings/ai',
  opts,
)
const push = useFetch<{
  content: 'title' | 'first_line'
  transport: { fcm: string | null; apns: string | null; problem: string | null }
}>('/api/settings/push', opts)
const channels = useFetch<AlertChannelDTO[]>('/api/alert-channels', opts)
const paging = useFetch<PagingView>('/api/settings/paging', opts)

const signupLabel: Record<SignupMode, string> = {
  invite: 'Invitation only',
  external: 'Anyone can sign up as external',
  viewer: 'Anyone can sign up as a viewer',
  member: 'Anyone can sign up as a member',
}
const on = (list: { enabled: boolean }[]) => list.filter((x) => x.enabled).length

/** The state and one line of each section, by its key. `null` data means it couldn't be loaded. */
const statuses = computed<Record<string, { state: State; text: string }>>(() => {
  const unknown = { state: 'unknown' as const, text: "Couldn't load its state" }
  const p = plan.data.value
  const m = mail.data.value
  const c = captcha.data.value
  const g = github.data.value
  const a = ai.data.value
  const pu = push.data.value
  const pg = paging.data.value
  return {
    plan: !p?.managed
      ? unknown
      : planBanner(p)
        ? { state: 'attention', text: planBanner(p)!.title }
        : { state: 'ok', text: `${p.plan.name} · within its limits` },
    branding: { state: 'ok', text: `${site.value.name}${site.value.logoUrl ? ' · logo' : ''} · ${site.value.accent}` },
    email: !m
      ? unknown
      : m.transport === 'none' || !m.from.value
        ? { state: 'attention', text: 'Not set up: invitations and password resets are only logged' }
        : {
            state: 'ok',
            text: `${m.transport === 'cloudflare' ? 'Cloudflare Email Sending' : 'SMTP'} · from ${m.from.value}`,
          },
    push: !pu
      ? unknown
      : pu.transport.problem
        ? { state: 'attention', text: pu.transport.problem }
        : pu.transport.fcm || pu.transport.apns
          ? {
              state: 'ok',
              text: `Phones get pushes · ${pu.content === 'title' ? 'title only' : 'title and first line'}`,
            }
          : { state: 'optional', text: 'No push relay: the apps get pushes through UnifiedPush only' },
    people: { state: 'ok', text: 'Everyone with an account, their roles and invitations' },
    'sign-up': settings.data.value ? { state: 'ok', text: signupLabel[settings.data.value.signup] } : unknown,
    'sign-in': !providers.data.value
      ? unknown
      : {
          state: 'ok',
          text: `${providers.data.value.oidc ? `${providers.data.value.oidc.name}${providers.data.value.password ? ' and passwords' : ' only'}` : 'Email and password'} · two-factor ${twoFactor.data.value?.required ? 'required for the team' : 'optional'}`,
        },
    'bot-protection': !c
      ? unknown
      : c.active
        ? {
            state: 'ok',
            text: `${c.provider === 'turnstile' ? 'Cloudflare Turnstile' : 'Google reCAPTCHA'} on sign-up and visitor forms`,
          }
        : c.provider !== 'none'
          ? { state: 'attention', text: `Not working: ${c.problem}` }
          : { state: 'optional', text: 'Off' },
    'audit-log': { state: 'ok', text: 'Who changed settings, people and apps, and every sign-in' },
    ai: !a
      ? unknown
      : !a.enabled
        ? { state: 'optional', text: 'Off' }
        : a.problem
          ? { state: 'attention', text: a.problem }
          : {
              state: 'ok',
              text: `On: ${
                Object.entries(a.features)
                  .filter(([, v]) => v)
                  .map(([k]) => ({ triage: 'triage', summaries: 'summaries', writing: 'writing help' })[k] ?? k)
                  .join(', ') || 'no features yet'
              }`,
            },
    automations: !autos.data.value
      ? unknown
      : !autos.data.value.automations.length
        ? { state: 'optional', text: 'None' }
        : autos.data.value.automations.some((x) => x.enabled && x.lastError)
          ? { state: 'attention', text: 'An automation failed' }
          : { state: 'ok', text: `${on(autos.data.value.automations)} on` },
    reminders: !reminders.data.value
      ? unknown
      : reminders.data.value.enabled
        ? {
            state: 'ok',
            text: `Every day at ${String(reminders.data.value.hour).padStart(2, '0')}:00 (${reminders.data.value.timeZone})`,
          }
        : { state: 'optional', text: 'Off' },
    'alert-channels': !channels.data.value
      ? unknown
      : !channels.data.value.length
        ? { state: 'optional', text: 'None: outages reach people only in the app and through their own pages' }
        : channels.data.value.some((x) => x.enabled && x.lastError)
          ? {
              state: 'attention',
              text: `${channels.data.value
                .filter((x) => x.enabled && x.lastError)
                .map((x) => x.name)
                .join(', ')} couldn’t send the last alert`,
            }
          : { state: 'ok', text: channels.data.value.map((x) => x.name).join(' · ') },
    paging: !pg
      ? unknown
      : pg.heartbeatStatus && !pg.heartbeatStatus.ok
        ? { state: 'attention', text: `Heartbeat failing: ${pg.heartbeatStatus.error}` }
        : { state: 'ok', text: pg.heartbeat ? `Heartbeat to ${pg.heartbeat.host}` : 'Default limits · no heartbeat' },
    apps: !apps.data.value
      ? unknown
      : !apps.data.value.apps.length
        ? { state: 'optional', text: 'None' }
        : apps.data.value.apps.some((x) => x.pendingScopes)
          ? { state: 'attention', text: 'An app asks for more access' }
          : { state: 'ok', text: `${on(apps.data.value.apps)} on` },
    integrations: { state: 'ok', text: 'Sign in from another app: let other products send their users here' },
    webhooks: !hooks.data.value
      ? unknown
      : !hooks.data.value.webhooks.length
        ? { state: 'optional', text: 'None' }
        : hooks.data.value.webhooks.some((x) => x.disabledReason)
          ? { state: 'attention', text: 'Tenzi turned a failing webhook off' }
          : hooks.data.value.webhooks.some((x) => x.failingSince)
            ? { state: 'attention', text: 'A webhook is failing' }
            : { state: 'ok', text: `${on(hooks.data.value.webhooks)} on` },
    api: api.data.value
      ? {
          state: 'ok',
          text: api.data.value.enabled
            ? `Access tokens allowed · ${api.data.value.tokens.length} in use`
            : 'Access tokens turned off',
        }
      : unknown,
    github: !g
      ? unknown
      : !g.appId
        ? { state: 'optional', text: 'Not set up' }
        : g.problem
          ? { state: 'attention', text: g.problem }
          : {
              state: 'ok',
              text: `${g.slug} · installed on ${g.installations.length} ${g.installations.length === 1 ? 'account' : 'accounts'}`,
            },
    export: { state: 'ok', text: 'Download everything in the workspace as a ZIP file' },
  }
})

const loading = computed(() => settings.status.value === 'pending' || settings.status.value === 'idle')
const sections = computed(() =>
  settingsSections({ internal: true, staff: true, admin: true, managed: !!settings.data.value?.managed }),
)
const rows = computed(() =>
  sections.value.map((x) => ({ ...x, ...(statuses.value[x.key] ?? { state: 'ok' as const, text: x.description }) })),
)
const attention = computed(() => rows.value.filter((r) => r.state === 'attention'))

const q = ref('')
const groups = computed(() => {
  const term = q.value.trim().toLowerCase()
  const match = (r: (typeof rows.value)[number]) =>
    !term || `${r.group} ${r.label} ${r.description} ${r.text} ${r.aliases ?? ''}`.toLowerCase().includes(term)
  return SETTINGS_GROUPS.map((group) => ({
    group,
    rows: rows.value.filter((r) => r.group === group && match(r)),
  })).filter((g) => g.rows.length)
})
const STATE_WORD: Record<State, string | null> = {
  attention: 'Needs attention',
  optional: 'Optional',
  unknown: 'Status unknown',
  ok: null,
}
</script>

<template>
  <div class="space-y-8">
    <div class="space-y-3">
      <div>
        <h1 class="text-lg font-semibold text-highlighted">Overview</h1>
        <p class="text-sm text-muted">
          Workspace-wide settings. They apply right away; values set through environment variables win and show as
          locked. Your own preferences are under
          <ULink to="/account" class="text-primary">Account</ULink>.
        </p>
      </div>
      <UInput
        v-model="q"
        icon="i-lucide-search"
        placeholder="Find a setting: email, two-factor, Slack, reminders…"
        class="w-full"
        aria-label="Find a setting"
      />
    </div>

    <section v-if="!q && attention.length" aria-labelledby="needs-attention">
      <h2 id="needs-attention" class="mb-2 flex items-center gap-2 text-sm font-semibold text-highlighted">
        <UIcon name="i-lucide-triangle-alert" class="size-4 text-warning" /> Needs attention
        <UBadge :label="String(attention.length)" color="warning" variant="subtle" size="sm" class="tabular-nums" />
      </h2>
      <ul class="divide-y divide-default rounded-lg border border-warning/40">
        <li v-for="r in attention" :key="r.id">
          <NuxtLink
            :to="r.to"
            class="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-elevated/50 focus-visible:bg-elevated focus-visible:outline-none"
          >
            <UIcon :name="r.icon" class="size-5 shrink-0 text-warning" />
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-medium text-highlighted"
                ><span>{{ r.label }}</span> <span class="font-normal text-dimmed">· {{ r.group }}</span></span
              >
              <span class="block text-sm text-muted">{{ r.text }}</span>
            </span>
            <span class="text-sm text-muted">Fix</span>
            <UIcon name="i-lucide-arrow-right" class="size-4 text-dimmed" />
          </NuxtLink>
        </li>
      </ul>
    </section>

    <div v-if="loading" class="space-y-2" aria-busy="true" aria-label="Loading settings">
      <USkeleton v-for="n in 6" :key="n" class="h-14 w-full rounded-lg" />
    </div>
    <template v-else>
      <section v-for="g in groups" :key="g.group" :aria-label="g.group">
        <h2 class="mb-2 text-sm font-semibold text-highlighted">{{ g.group }}</h2>
        <ul class="divide-y divide-default rounded-lg border border-default">
          <li v-for="r in g.rows" :key="r.id" :data-settings-state="r.state">
            <NuxtLink
              :to="r.to"
              class="flex items-center gap-4 px-4 py-2.5 transition-colors hover:bg-elevated/50 focus-visible:bg-elevated focus-visible:outline-none"
            >
              <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-elevated"
                ><UIcon :name="r.icon" class="size-5 text-muted"
              /></span>
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-medium text-highlighted">{{ r.label }}</span>
                <!-- The state in words first; colour only adds to it. -->
                <span class="block text-sm text-muted sm:truncate">
                  <span
                    v-if="STATE_WORD[r.state]"
                    :class="r.state === 'attention' ? 'font-medium text-warning' : 'text-dimmed'"
                    >{{ STATE_WORD[r.state] }}: </span
                  >{{ r.text }}
                </span>
              </span>
              <UIcon name="i-lucide-chevron-right" class="size-4 text-dimmed" />
            </NuxtLink>
          </li>
        </ul>
      </section>
      <UEmpty
        v-if="!groups.length"
        variant="outline"
        icon="i-lucide-search-x"
        title="No setting matches"
        :description="`Nothing about “${q}”. Your own notifications and paging are under Account.`"
        :actions="[{ label: 'Clear the search', color: 'neutral', variant: 'outline', onClick: () => (q = '') }]"
      />
    </template>
  </div>
</template>
