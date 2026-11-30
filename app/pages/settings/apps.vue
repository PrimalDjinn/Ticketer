<script setup lang="ts">
/** Settings → Apps: software that works in Ticketer with its own account. See docs/admin/apps.md. */
definePageMeta({ middleware: ['auth', 'admin'] })

interface AppView {
  id: string
  kind: 'custom' | 'shared'
  name: string
  description: string
  homepageUrl: string | null
  iconUrl: string | null
  manifestUrl: string | null
  scopes: string[]
  pendingScopes: string[] | null
  enabled: boolean
  bot: { id: string; name: string | null } | null
  webhook: { url: string; events: string[] } | null
  interactionsUrl: string | null
  extensions: { type: string; key: string; label: string }[]
  createdAt: string
}
interface DeliveryView {
  id: string
  eventType: string
  status: 'pending' | 'success' | 'failed'
  attempts: number
  responseStatus: number | null
  responseMs: number | null
  createdAt: string
}

const toast = useToast()
/** One app's endpoint, as a plain string (route-typed template literals overwhelm the type checker). */
const appUrl = (id: string, rest = ''): string => `/api/settings/apps/${id}${rest}`
const { data, refresh } = await useFetch<{ apps: AppView[]; events: string[] }>('/api/settings/apps', { default: () => ({ apps: [], events: [] }) })

// --- create -----------------------------------------------------------------------------------------------------------
const createOpen = ref(false)
const mode = ref<'form' | 'manifest' | 'url'>('form')
const draft = ref({ name: '', description: '', scopes: ['tickets:read'] as string[], webhookUrl: '', interactionsUrl: '', manifest: '', manifestUrl: '' })
const creating = ref(false)
const shown = ref<{ name: string; token?: string; secret?: string } | null>(null)

function toggleScope(scope: string, on: boolean) {
  draft.value.scopes = on ? [...new Set([...draft.value.scopes, scope])] : draft.value.scopes.filter((s) => s !== scope)
}
function manifestFromForm() {
  const d = draft.value
  return {
    manifestVersion: 1,
    name: d.name,
    description: d.description,
    scopes: d.scopes,
    ...(d.webhookUrl ? { webhook: { url: d.webhookUrl, events: ['*'] } } : {}),
    ...(d.interactionsUrl ? { interactions: { url: d.interactionsUrl } } : {}),
  }
}
async function create() {
  creating.value = true
  try {
    const body = mode.value === 'url' ? { manifestUrl: draft.value.manifestUrl } : { manifest: mode.value === 'manifest' ? draft.value.manifest : manifestFromForm() }
    const result = await $fetch<{ app: AppView; token: string; secret: string }>('/api/settings/apps', { method: 'POST', body })
    shown.value = { name: result.app.name, token: result.token, secret: result.secret }
    createOpen.value = false
    draft.value = { name: '', description: '', scopes: ['tickets:read'], webhookUrl: '', interactionsUrl: '', manifest: '', manifestUrl: '' }
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not create the app'), color: 'error' })
  } finally {
    creating.value = false
  }
}
const canCreate = computed(() => {
  const d = draft.value
  if (mode.value === 'form') return !!d.name.trim()
  if (mode.value === 'manifest') return !!d.manifest.trim()
  return !!d.manifestUrl.trim()
})

// --- actions ----------------------------------------------------------------------------------------------------------
async function call<T>(promise: Promise<T>, success?: string) {
  try {
    const result = await promise
    if (success) toast.add({ title: success, color: 'success' })
    await refresh()
    return result
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
    return null
  }
}
const setEnabled = (app: AppView, enabled: boolean) => call($fetch<unknown>(appUrl(app.id, ''), { method: 'PATCH', body: { enabled } }))
const approve = (app: AppView) => call($fetch<unknown>(appUrl(app.id, ''), { method: 'PATCH', body: { approvePendingScopes: true } }), 'Extra access approved')
const checkUpdate = (app: AppView) => call($fetch<unknown>(appUrl(app.id, '/refresh'), { method: 'POST' }), 'Manifest checked')
async function newToken(app: AppView) {
  if (!confirm(`Create a new token for ${app.name}? Its current tokens stop working at once.`)) return
  const result = await call($fetch<{ token: string }>(appUrl(app.id, '/token'), { method: 'POST' }))
  if (result) shown.value = { name: app.name, token: result.token }
}
async function newSecret(app: AppView) {
  if (!confirm(`Create a new signing secret for ${app.name}? The old one stops working at once.`)) return
  const result = await call($fetch<{ secret: string }>(appUrl(app.id, '/secret'), { method: 'POST' }))
  if (result) shown.value = { name: app.name, secret: result.secret }
}
async function uninstall(app: AppView) {
  if (!confirm(`Uninstall ${app.name}? Its tokens and webhook stop at once. What it did stays in history.`)) return
  await call($fetch<unknown>(appUrl(app.id, ''), { method: 'DELETE' }), `${app.name} uninstalled`)
}
const deliveriesFor = ref<AppView | null>(null)
const deliveries = ref<DeliveryView[]>([])
const deliveriesOpen = computed({ get: () => !!deliveriesFor.value, set: (v) => !v && (deliveriesFor.value = null) })
async function showDeliveries(app: AppView) {
  deliveriesFor.value = app
  deliveries.value = await $fetch<DeliveryView[]>(appUrl(app.id, '/deliveries'))
}
const actions = (app: AppView) => [
  [
    ...(app.webhook ? [{ label: 'Deliveries', icon: 'i-lucide-list', onSelect: () => showDeliveries(app) }] : []),
    ...(app.manifestUrl ? [{ label: 'Check for updates', icon: 'i-lucide-refresh-cw', onSelect: () => checkUpdate(app) }] : []),
  ],
  [
    { label: 'New token', icon: 'i-lucide-key-round', onSelect: () => newToken(app) },
    { label: 'New signing secret', icon: 'i-lucide-signature', onSelect: () => newSecret(app) },
  ],
  [{ label: 'Uninstall', icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => uninstall(app) }],
]
const statusColor = (s: DeliveryView['status']) => (s === 'success' ? 'success' : s === 'pending' ? 'warning' : 'error')

async function copy(text: string) {
  await navigator.clipboard.writeText(text)
  toast.add({ title: 'Copied', icon: 'i-lucide-copy-check' })
}
</script>

<template>
  <div class="space-y-8">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-lg font-semibold text-highlighted">Apps</h1>
        <p class="max-w-2xl text-sm text-muted">
          Apps are other software (a Slack bridge, a sync with another tracker, your own tool) that work in Ticketer with their own account, within
          the access you give them. They show up in history under their own name.
          <ULink to="https://primaldjinn.github.io/Ticketer/integrate/apps" target="_blank" class="text-primary">Build an app</ULink>
        </p>
      </div>
      <UButton icon="i-lucide-plus" label="Add app" @click="createOpen = true" />
    </div>

    <UEmpty v-if="!data.apps.length" icon="i-lucide-blocks" title="No apps yet" description="Add one you've built, or install one from its manifest address." />

    <ul v-else class="divide-y divide-default rounded-lg border border-default">
      <li v-for="app in data.apps" :key="app.id" class="space-y-2 px-4 py-3.5">
        <div class="flex flex-wrap items-center gap-3">
          <img v-if="app.iconUrl" :src="app.iconUrl" alt="" class="size-8 rounded-md" referrerpolicy="no-referrer" />
          <span v-else class="grid size-8 place-items-center rounded-md bg-elevated"><UIcon name="i-lucide-blocks" class="size-4 text-muted" /></span>
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-center gap-2 text-sm font-medium text-highlighted">
              {{ app.name }}
              <UBadge :label="app.kind === 'shared' ? 'Installed' : 'Custom'" color="neutral" variant="subtle" size="sm" />
              <UBadge v-if="!app.enabled" label="Off" color="neutral" variant="subtle" size="sm" />
            </p>
            <p class="text-xs text-muted">
              {{ app.scopes.length ? app.scopes.map(scopeLabel).join(', ') : 'No access to data' }}
              <template v-if="app.webhook"> · events {{ app.webhook.events.includes('*') ? 'all' : app.webhook.events.length }}</template>
              <template v-if="app.bot"> · acts as {{ app.bot.name }}</template>
            </p>
          </div>
          <USwitch :model-value="app.enabled" :aria-label="`${app.name} on`" @update:model-value="(v) => setEnabled(app, v)" />
          <UDropdownMenu :items="actions(app)" :content="{ align: 'end' }">
            <UButton icon="i-lucide-ellipsis-vertical" color="neutral" variant="ghost" :aria-label="`Actions for ${app.name}`" />
          </UDropdownMenu>
        </div>
        <UAlert
          v-if="app.pendingScopes"
          color="warning"
          variant="subtle"
          icon="i-lucide-shield-alert"
          title="Wants more access"
          :description="`A newer version asks to: ${app.pendingScopes.filter((s) => !app.scopes.includes(s)).map(scopeLabel).join(', ')}. Until you approve, it keeps its current access.`"
          :actions="[{ label: 'Approve', onClick: () => approve(app) }]"
        />
      </li>
    </ul>

    <!-- Add -->
    <UModal v-model:open="createOpen" title="Add an app">
      <template #body>
        <div class="space-y-4">
          <UTabs
            v-model="mode"
            :items="[
              { label: 'Create', value: 'form' },
              { label: 'Paste manifest', value: 'manifest' },
              { label: 'From address', value: 'url' },
            ]"
            :content="false"
            size="sm"
          />
          <form v-if="mode === 'form'" id="app-form" class="space-y-4" @submit.prevent="create">
            <UFormField label="Name" required>
              <UInput v-model="draft.name" placeholder="Release bot" maxlength="60" required class="w-full" />
            </UFormField>
            <UFormField label="Description">
              <UInput v-model="draft.description" maxlength="500" class="w-full" />
            </UFormField>
            <fieldset class="space-y-1.5">
              <legend class="text-sm font-medium text-default">Access</legend>
              <div class="divide-y divide-default rounded-md border border-default">
                <div v-for="g in SCOPE_GROUPS" :key="g.read" class="flex items-center gap-4 px-3 py-2 text-sm">
                  <span class="flex-1">{{ g.label }}</span>
                  <UCheckbox :model-value="draft.scopes.includes(g.read)" label="Read" :aria-label="`${g.label}: read`" @update:model-value="(v) => toggleScope(g.read, !!v)" />
                  <UCheckbox v-if="g.write" :model-value="draft.scopes.includes(g.write)" label="Change" :aria-label="`${g.label}: change`" @update:model-value="(v) => toggleScope(g.write!, !!v)" />
                  <span v-else class="w-[4.5rem]" />
                </div>
              </div>
            </fieldset>
            <UFormField label="Webhook address" help="Optional. Every event is sent here, signed with the app's secret.">
              <UInput v-model="draft.webhookUrl" type="url" placeholder="https://bot.example.com/ticketer/events" class="w-full" />
            </UFormField>
          </form>
          <form v-else-if="mode === 'manifest'" id="app-form" @submit.prevent="create">
            <UFormField label="Manifest" help="The app's JSON manifest. See Build an app in the docs.">
              <UTextarea v-model="draft.manifest" :rows="10" class="w-full font-mono text-xs" placeholder='{ "manifestVersion": 1, "name": "…", "scopes": ["tickets:read"] }' />
            </UFormField>
          </form>
          <form v-else id="app-form" @submit.prevent="create">
            <UFormField label="Manifest address" help="The https:// address the app's developer gives you. Ticketer reads it now and checks it for changes.">
              <UInput v-model="draft.manifestUrl" type="url" placeholder="https://app.example.com/ticketer/manifest.json" class="w-full" />
            </UFormField>
          </form>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="createOpen = false" />
          <UButton type="submit" form="app-form" label="Add app" :loading="creating" :disabled="!canCreate" />
        </div>
      </template>
    </UModal>

    <!-- Credentials, once -->
    <UModal :open="!!shown" :title="`Credentials for ${shown?.name ?? ''}`" :dismissible="false" @update:open="(v) => !v && (shown = null)">
      <template #body>
        <div class="space-y-3 text-sm">
          <p>Copy these into the app's configuration. They won't be shown again.</p>
          <div v-if="shown?.token" class="space-y-1">
            <p class="font-medium text-highlighted">Token</p>
            <div class="flex items-center gap-2 rounded-md border border-default bg-elevated/50 p-2">
              <code class="min-w-0 flex-1 font-mono text-xs break-all">{{ shown.token }}</code>
              <UButton icon="i-lucide-copy" color="neutral" variant="ghost" aria-label="Copy the token" @click="copy(shown.token!)" />
            </div>
          </div>
          <div v-if="shown?.secret" class="space-y-1">
            <p class="font-medium text-highlighted">Signing secret</p>
            <div class="flex items-center gap-2 rounded-md border border-default bg-elevated/50 p-2">
              <code class="min-w-0 flex-1 font-mono text-xs break-all">{{ shown.secret }}</code>
              <UButton icon="i-lucide-copy" color="neutral" variant="ghost" aria-label="Copy the signing secret" @click="copy(shown.secret!)" />
            </div>
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end">
          <UButton label="I have copied them" @click="shown = null" />
        </div>
      </template>
    </UModal>

    <USlideover v-model:open="deliveriesOpen" :title="`Deliveries to ${deliveriesFor?.name ?? ''}`" description="The last 50, kept for 7 days.">
      <template #body>
        <p v-if="!deliveries.length" class="text-sm text-muted">Nothing sent yet.</p>
        <ul class="space-y-2">
          <li v-for="d in deliveries" :key="d.id" class="flex flex-wrap items-center gap-2 rounded-md border border-default p-3 text-sm">
            <UBadge :label="d.status" :color="statusColor(d.status)" variant="subtle" size="sm" />
            <span class="font-mono text-xs">{{ d.eventType }}</span>
            <span class="text-xs text-muted">{{ d.responseStatus ? `answered ${d.responseStatus}` : 'no answer' }} · {{ d.attempts }} attempts</span>
            <span class="ms-auto text-xs text-muted"><NuxtTime :datetime="d.createdAt" relative /></span>
          </li>
        </ul>
      </template>
    </USlideover>
  </div>
</template>
