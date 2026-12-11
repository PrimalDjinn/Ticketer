<script setup lang="ts">
/**
 * Settings overview: every section in its group, with one line on its state, what needs attention first, and a search
 * that also knows the words people use (Slack, two-factor, SMTP). States (design/ux/decisions.md, decision 4):
 *  - attention: something set up is failing, an app wants more access, a plan limit, or email (which invitations and
 *    password resets need) isn't set up;
 *  - optional: off or not set up, which is fine (no single sign-on, no push relay, bot protection off, no webhooks…);
 *  - unknown: its state couldn't be loaded (a request failed);
 *  - loading: its requests haven't answered yet (a skeleton, never "unknown");
 *  - ok: everything else.
 */
definePageMeta({ middleware: ['auth', 'admin'] })

type State = 'ok' | 'attention' | 'optional' | 'unknown' | 'loading'
type Status = { state: State; text: string }
type Mail = { transport: 'cloudflare' | 'smtp' | 'none'; from: { value: string } }
type Hooks = { webhooks: { enabled: boolean; failingSince: string | null; disabledReason: string | null }[] }
type PagingView = {
  heartbeat: { host: string } | null
  heartbeatStatus: { ok: boolean; error: string | null } | null
  telegram: { connected: boolean; username: string | null; problem: string | null }
}
type Oidc = {
  enabled: { value: boolean }
  name: { value: string }
  only: { value: boolean }
  active: boolean
  problem: string | null
  passwordOverride: boolean
}
const { site } = useSite()
// Each request on its own: one that fails makes its row "Status unknown", not the page.
const opts = { server: false, lazy: true } as const
const settings = useFetch<{ signup: SignupMode; managed: boolean }>('/api/settings', opts)
// The plan is loaded by the Settings page around this one (pages/settings.vue); the same key shares that request.
const plan = useFetch<PlanView>('/api/settings/plan', { key: 'settings-plan' })
const mail = useFetch<Mail>('/api/settings/mail', opts)
// The admin view of single sign-on: it says when SSO is switched on but can't work (the public one only hides it).
const oidc = useFetch<Oidc>('/api/settings/oidc', opts)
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

type Req<T> = { data: Ref<T | null | undefined>; status: Ref<string> }
const unknown: Status = { state: 'unknown', text: "Couldn't load its state" }
const waiting: Status = { state: 'loading', text: '' }
/** A row from its requests: loading until all of them answer, unknown if any failed, else what `fn` says. */
function from<A>(reqs: [Req<A>], fn: (a: A) => Status): Status
function from<A, B>(reqs: [Req<A>, Req<B>], fn: (a: A, b: B) => Status): Status
function from(reqs: Req<unknown>[], fn: (...xs: never[]) => Status): Status {
  if (reqs.some((r) => r.status.value === 'error')) return unknown
  if (reqs.some((r) => r.status.value !== 'success' || r.data.value == null)) return waiting
  return (fn as (...xs: unknown[]) => Status)(...reqs.map((r) => r.data.value))
}
const all = [settings, plan, mail, oidc, twoFactor, reminders, captcha, github, api, hooks, apps, autos, ai, push, channels, paging]
const settled = computed(() => all.every((r) => r.status.value === 'success' || r.status.value === 'error'))

/** The state and one line of each section, by its key. */
const statuses = computed<Record<string, Status>>(() => ({
  plan: from([plan], (p) =>
    !p.managed
      ? unknown
      : planBanner(p)
        ? { state: 'attention', text: planBanner(p)!.title }
        : { state: 'ok', text: `${p.plan.name} · within its limits` },
  ),
  branding: { state: 'ok', text: `${site.value.name}${site.value.logoUrl ? ' · logo' : ''} · ${site.value.accent}` },
  email: from([mail], (m) =>
    m.transport === 'none' || !m.from.value
      ? { state: 'attention', text: 'Not set up: invitations and password resets are only logged' }
      : { state: 'ok', text: `${m.transport === 'cloudflare' ? 'Cloudflare Email Sending' : 'SMTP'} · from ${m.from.value}` },
  ),
  push: from([push], (pu) =>
    pu.transport.problem
      ? { state: 'attention', text: pu.transport.problem }
      : pu.transport.fcm || pu.transport.apns
        ? { state: 'ok', text: `Phones get pushes · ${pu.content === 'title' ? 'title only' : 'title and first line'}` }
        : { state: 'optional', text: 'No push relay: the apps get pushes through UnifiedPush only' },
  ),
  people: { state: 'ok', text: 'Everyone with an account, their roles and invitations' },
  'sign-up': from([settings], (x) => ({ state: 'ok', text: signupLabel[x.signup] })),
  // Both requests count: if two-factor can't be read, the row can't say what sign-in looks like.
  'sign-in': from([oidc, twoFactor], (o, t) => {
    const name = o.name.value || 'Single sign-on'
    if (o.enabled.value && o.problem) return { state: 'attention', text: `${name} is on but can’t work: ${o.problem}` }
    const only = o.active && o.only.value && !o.passwordOverride
    const how = o.active ? `${name}${only ? ' only' : ' and passwords'}` : 'Email and password'
    return { state: 'ok', text: `${how} · two-factor ${t.required ? 'required for the team' : 'optional'}` }
  }),
  'bot-protection': from([captcha], (c) =>
    c.active
      ? { state: 'ok', text: `${c.provider === 'turnstile' ? 'Cloudflare Turnstile' : 'Google reCAPTCHA'} on sign-up and visitor forms` }
      : c.provider !== 'none'
        ? { state: 'attention', text: `Not working: ${c.problem}` }
        : { state: 'optional', text: 'Off' },
  ),
  'audit-log': { state: 'ok', text: 'Who changed settings, people and apps, and every sign-in' },
  ai: from([ai], (a) =>
    !a.enabled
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
  ),
  automations: from([autos], ({ automations: list }) =>
    !list.length
      ? { state: 'optional', text: 'None' }
      : list.some((x) => x.enabled && x.lastError)
        ? { state: 'attention', text: 'An automation failed' }
        : { state: 'ok', text: `${on(list)} on` },
  ),
  reminders: from([reminders], (r) =>
    r.enabled
      ? { state: 'ok', text: `Every day at ${String(r.hour).padStart(2, '0')}:00 (${r.timeZone})` }
      : { state: 'optional', text: 'Off' },
  ),
  'alert-channels': from([channels], (list) => {
    if (!list.length)
      return { state: 'optional', text: 'None: outages reach people only in the app and through their own pages' }
    const enabled = list.filter((x) => x.enabled)
    if (!enabled.length) return { state: 'optional', text: 'All off: alerts go to no channel' }
    const failing = enabled.filter((x) => x.failing)
    if (failing.length)
      return { state: 'attention', text: `${failing.map((x) => x.name).join(', ')} couldn’t send the last alert` }
    const off = list.length - enabled.length
    return { state: 'ok', text: `${enabled.map((x) => x.name).join(' · ')}${off ? ` · ${off} off` : ''}` }
  }),
  paging: from([paging], (pg) =>
    pg.telegram.problem
      ? { state: 'attention', text: `Telegram bot: ${pg.telegram.problem}` }
      : pg.heartbeatStatus && !pg.heartbeatStatus.ok
        ? { state: 'attention', text: `Heartbeat failing: ${pg.heartbeatStatus.error}` }
        : { state: 'ok', text: pg.heartbeat ? `Heartbeat to ${pg.heartbeat.host}` : 'Default limits · no heartbeat' },
  ),
  apps: from([apps], ({ apps: list }) =>
    !list.length
      ? { state: 'optional', text: 'None' }
      : list.some((x) => x.pendingScopes)
        ? { state: 'attention', text: 'An app asks for more access' }
        : { state: 'ok', text: `${on(list)} on` },
  ),
  integrations: { state: 'ok', text: 'Sign in from another app: let other products send their users here' },
  // Only Tenzi switching a webhook off, or one that's on and failing, needs attention: one an admin switched off,
  // whatever its old failures, is just off.
  webhooks: from([hooks], ({ webhooks: list }) =>
    !list.length
      ? { state: 'optional', text: 'None' }
      : list.some((x) => !x.enabled && x.disabledReason)
        ? { state: 'attention', text: 'Tenzi turned a failing webhook off' }
        : list.some((x) => x.enabled && x.failingSince)
          ? { state: 'attention', text: 'A webhook is failing' }
          : !on(list)
            ? { state: 'optional', text: 'All off' }
            : { state: 'ok', text: `${on(list)} on` },
  ),
  api: from([api], (x) => ({
    state: 'ok',
    text: x.enabled ? `Access tokens allowed · ${x.tokens.length} in use` : 'Access tokens turned off',
  })),
  github: from([github], (g) =>
    !g.appId
      ? { state: 'optional', text: 'Not set up' }
      : g.problem
        ? { state: 'attention', text: g.problem }
        : { state: 'ok', text: `${g.slug} · installed on ${g.installations.length} ${g.installations.length === 1 ? 'account' : 'accounts'}` },
  ),
  export: { state: 'ok', text: 'Download everything in the workspace as a ZIP file' },
}))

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
  loading: null,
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

    <!-- Only once every request has answered, so the list doesn't grow under the reader. -->
    <section v-if="!q && settled && attention.length" aria-labelledby="needs-attention">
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
                <USkeleton v-if="r.state === 'loading'" class="mt-1 h-4 w-48 max-w-full" aria-label="Loading its state" />
                <span v-else class="block text-sm text-muted sm:truncate">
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
