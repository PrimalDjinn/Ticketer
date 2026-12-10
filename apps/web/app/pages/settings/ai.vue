<script setup lang="ts">
/** Settings → AI: the switch, the provider, the classifier, each feature and the daily limits. See docs/admin/ai.md. */
definePageMeta({ middleware: ['auth', 'admin'] })

type Source = 'env' | 'settings' | 'unset'
interface AiView {
  /** Managed mode: who provides AI (`by` null = this workspace chooses), and this month's credits. */
  managed: { by: string | null; byoKey: boolean; credits: { used: number; max: number | null } } | null
  enabled: boolean
  provider: 'workers-ai' | 'openai' | 'anthropic'
  model: string
  baseUrl: string
  cloudflareAccountId: string
  classifier: 'clef-flash' | 'clef' | 'jev' | 'llm'
  features: { summaries: boolean; writing: boolean; triage: boolean }
  triage: { labels: 'suggest' | 'apply'; urgency: 'suggest' | 'apply'; spam: boolean; duplicates: 'off' | 'suggest' | 'reply'; guide: string }
  limits: { dailyTokens: number; perPersonDaily: number }
  secrets: { apiKey: Source; cloudflareApiToken: Source; openrouterApiKey: Source }
  hasBinding: boolean
  defaultModel: string
  problem: string | null
  usage: {
    today: { feature: string; calls: number; failed: number; tokens: number }[]
    month: { feature: string; calls: number; failed: number; tokens: number }[]
    suggestions: { accepted: number; dismissed: number }
  }
}

const toast = useToast()
const { data, refresh } = await useFetch<AiView>('/api/settings/ai')
/** The loaded settings: the page renders only once they are (`v-if="data"`), slots included. */
const v = computed(() => data.value!)

const draft = ref({
  provider: 'workers-ai' as AiView['provider'],
  model: '',
  baseUrl: '',
  cloudflareAccountId: '',
  classifier: 'clef-flash' as AiView['classifier'],
  triage: { labels: 'suggest', urgency: 'suggest', spam: true, duplicates: 'suggest', guide: '' } as AiView['triage'],
  limits: { dailyTokens: 2_000_000, perPersonDaily: 100 },
  apiKey: '',
  cloudflareApiToken: '',
  openrouterApiKey: '',
})
function reset() {
  if (!data.value) return
  const d = data.value
  draft.value = {
    provider: d.provider,
    model: d.provider === 'workers-ai' && d.model === d.defaultModel ? '' : d.model,
    baseUrl: d.baseUrl,
    cloudflareAccountId: d.cloudflareAccountId,
    classifier: d.classifier,
    triage: { ...d.triage },
    limits: { ...d.limits },
    apiKey: '',
    cloudflareApiToken: '',
    openrouterApiKey: '',
  }
}
watch(data, reset, { immediate: true })

const PROVIDERS = [
  { value: 'workers-ai', label: 'Cloudflare Workers AI', description: 'Cheap open models. No key on Cloudflare; from Node, an account ID and API token.' },
  { value: 'openai', label: 'OpenAI-compatible', description: 'OpenAI, OpenRouter, Ollama, vLLM, LiteLLM, or your own gateway.' },
  { value: 'anthropic', label: 'Anthropic-compatible', description: 'Anthropic’s API, or a service that speaks its format.' },
]
const CLASSIFIERS = [
  { value: 'clef-flash', label: 'Clef Flash (Workers AI)', description: 'Cloudflare’s decision model: a probability per label. About $0.04 per million tokens.' },
  { value: 'clef', label: 'Clef (Workers AI)', description: 'The larger Clef: more accurate, about $0.24 per million tokens.' },
  { value: 'jev', label: 'Jev (OpenRouter)', description: 'TypeSafe’s decision model, through OpenRouter. Needs an OpenRouter key.' },
  { value: 'llm', label: 'The writing model', description: 'The model above picks labels too. No probabilities.' },
]
const needsCloudflare = computed(() => !data.value?.hasBinding && (draft.value.provider === 'workers-ai' || draft.value.classifier.startsWith('clef')))
const FEATURES: { key: keyof AiView['features']; label: string; description: string }[] = [
  { key: 'triage', label: 'Triage new tickets', description: 'Labels, urgency and possible spam, when a ticket is opened.' },
  { key: 'summaries', label: 'Summaries', description: 'A **Summarise** button on tickets for the team.' },
  { key: 'writing', label: 'Writing help', description: 'Draft a reply, or improve, shorten or fix text, in the reply box.' },
]
const featureLabel = (f: string) => ({ triage: 'Triage', summary: 'Summaries', writing: 'Writing', test: 'Tests' })[f] ?? f

const saving = ref(false)
async function save(extra: Record<string, unknown> = {}) {
  saving.value = true
  const d = draft.value
  try {
    await $fetch('/api/settings/ai', {
      method: 'PATCH',
      body: {
        provider: d.provider,
        model: d.model,
        baseUrl: d.baseUrl,
        cloudflareAccountId: d.cloudflareAccountId,
        classifier: d.classifier,
        triage: d.triage,
        limits: d.limits,
        ...(d.apiKey ? { apiKey: d.apiKey } : {}),
        ...(d.cloudflareApiToken ? { cloudflareApiToken: d.cloudflareApiToken } : {}),
        ...(d.openrouterApiKey ? { openrouterApiKey: d.openrouterApiKey } : {}),
        ...extra,
      },
    })
    await refresh()
    toast.add({ title: 'AI settings saved', color: 'success' })
    return true
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
    await refresh()
    return false
  } finally {
    saving.value = false
  }
}
const setEnabled = (enabled: boolean) => save({ enabled })
const setFeature = (key: keyof AiView['features'], on: boolean) => save({ features: { [key]: on } })
async function clearSecret(key: 'apiKey' | 'cloudflareApiToken' | 'openrouterApiKey') {
  await save({ [key]: null })
}

const testing = ref(false)
const results = ref<{ what: string; ok: boolean; detail: string }[] | null>(null)
async function test() {
  if (!(await save())) return
  testing.value = true
  results.value = null
  try {
    results.value = (await $fetch<{ results: { what: string; ok: boolean; detail: string }[] }>('/api/settings/ai/test', { method: 'POST' })).results
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    testing.value = false
  }
}
const tokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))
const todayTokens = computed(() => data.value?.usage.today.reduce((s, r) => s + r.tokens, 0) ?? 0)
</script>

<template>
  <div v-if="data" class="mx-auto max-w-3xl space-y-8">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h2 class="text-lg font-semibold text-highlighted">AI</h2>
        <p class="text-sm text-muted">
          Triage, summaries and writing help for the team. Off until you turn it on. Ticket text is sent to the provider you choose.
        </p>
      </div>
      <USwitch :model-value="v.enabled" :loading="saving" label="AI on" @update:model-value="setEnabled" />
    </div>

    <UAlert v-if="v.problem" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :title="v.problem" />

    <UAlert
      v-if="v.managed?.by"
      color="neutral"
      variant="subtle"
      icon="i-lucide-building-2"
      :title="`AI is provided by ${v.managed.by}`"
      :description="v.managed.credits.max === null ? 'The model and keys are managed for you.' : `The model and keys are managed for you. Your plan includes ${v.managed.credits.max.toLocaleString()} AI credits a month (one credit is 1,000 tokens); ${v.managed.credits.used.toLocaleString()} used this month.`"
    />
    <UAlert
      v-else-if="v.managed && v.managed.credits.max !== null"
      color="neutral"
      variant="subtle"
      icon="i-lucide-gauge"
      :title="`${v.managed.credits.used.toLocaleString()} of ${v.managed.credits.max.toLocaleString()} AI credits used this month`"
      description="One credit is 1,000 tokens. Calls made with your own API key are not counted."
    />

    <!-- Provider -->
    <section v-if="!v.managed?.by" class="space-y-4">
      <h3 class="font-medium text-highlighted">Writing model</h3>
      <URadioGroup v-model="draft.provider" :items="PROVIDERS" aria-label="Provider" />
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField :label="draft.provider === 'workers-ai' ? 'Model (optional)' : 'Model'" :hint="draft.provider === 'workers-ai' ? `Default ${v.defaultModel}` : undefined">
          <UInput v-model="draft.model" :placeholder="draft.provider === 'workers-ai' ? v.defaultModel : draft.provider === 'anthropic' ? 'claude-…' : 'gpt-… or provider/model'" class="w-full" />
        </UFormField>
        <UFormField v-if="draft.provider !== 'workers-ai'" label="Base URL (optional)" :hint="draft.provider === 'openai' ? 'Default https://api.openai.com/v1' : 'Default https://api.anthropic.com/v1'">
          <UInput v-model="draft.baseUrl" placeholder="https://openrouter.ai/api/v1" class="w-full" />
        </UFormField>
        <UFormField v-if="draft.provider !== 'workers-ai'" label="API key">
          <UInput v-model="draft.apiKey" type="password" autocomplete="off" :placeholder="v.secrets.apiKey === 'unset' ? 'Paste a key' : 'Set — paste to replace'" :disabled="v.secrets.apiKey === 'env'" class="w-full" />
          <template #help>
            <span v-if="v.secrets.apiKey === 'env'">Set by <code>NUXT_AI_API_KEY</code>.</span>
            <UButton v-else-if="v.secrets.apiKey === 'settings'" label="Remove key" size="xs" color="neutral" variant="link" class="p-0" @click="clearSecret('apiKey')" />
          </template>
        </UFormField>
      </div>
    </section>

    <!-- Classifier -->
    <section v-if="!v.managed?.by" class="space-y-4">
      <h3 class="font-medium text-highlighted">Classifier</h3>
      <p class="text-sm text-muted">Picks labels, urgency and spam for triage. A decision model is cheaper and gives a confidence for each label.</p>
      <URadioGroup v-model="draft.classifier" :items="CLASSIFIERS" aria-label="Classifier" />
      <UFormField v-if="draft.classifier === 'jev'" label="OpenRouter API key">
        <UInput v-model="draft.openrouterApiKey" type="password" autocomplete="off" :placeholder="v.secrets.openrouterApiKey === 'unset' ? 'Paste a key' : 'Set — paste to replace'" :disabled="v.secrets.openrouterApiKey === 'env'" class="w-full" />
        <template #help>
          <span v-if="v.secrets.openrouterApiKey === 'env'">Set by <code>NUXT_AI_OPENROUTER_API_KEY</code>.</span>
        </template>
      </UFormField>
    </section>

    <!-- Cloudflare from Node -->
    <section v-if="needsCloudflare && !v.managed?.by" class="space-y-4 rounded-lg border border-default p-4">
      <h3 class="font-medium text-highlighted">Cloudflare account</h3>
      <p class="text-sm text-muted">This server isn’t on Cloudflare, so Workers AI is reached with an API token that has the <strong>Workers AI</strong> permission.</p>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField label="Account ID">
          <UInput v-model="draft.cloudflareAccountId" placeholder="32 hex characters" class="w-full" />
        </UFormField>
        <UFormField label="API token">
          <UInput v-model="draft.cloudflareApiToken" type="password" autocomplete="off" :placeholder="v.secrets.cloudflareApiToken === 'unset' ? 'Paste a token' : 'Set — paste to replace'" :disabled="v.secrets.cloudflareApiToken === 'env'" class="w-full" />
          <template #help>
            <span v-if="v.secrets.cloudflareApiToken === 'env'">Set by <code>NUXT_AI_CLOUDFLARE_API_TOKEN</code>.</span>
          </template>
        </UFormField>
      </div>
    </section>

    <div class="flex flex-wrap gap-2">
      <UButton label="Save" :loading="saving" @click="save()" />
      <UButton label="Test" icon="i-lucide-flask-conical" color="neutral" variant="outline" :loading="testing" @click="test" />
    </div>
    <ul v-if="results" class="space-y-1 text-sm" aria-label="Test results">
      <li v-for="r in results" :key="r.what" class="flex items-start gap-2">
        <UIcon :name="r.ok ? 'i-lucide-circle-check' : 'i-lucide-circle-x'" :class="r.ok ? 'text-success' : 'text-error'" class="mt-0.5 size-4 shrink-0" />
        <span><strong>{{ r.what }}</strong>: {{ r.detail }}</span>
      </li>
    </ul>

    <!-- Features -->
    <section class="space-y-3">
      <h3 class="font-medium text-highlighted">Features</h3>
      <div v-for="f in FEATURES" :key="f.key" class="flex items-start justify-between gap-4 rounded-lg border border-default p-3">
        <div>
          <p class="text-sm font-medium text-default">{{ f.label }}</p>
          <p class="text-sm text-muted">{{ f.description.replaceAll('**', '') }}</p>
        </div>
        <USwitch :model-value="v.features[f.key]" :aria-label="f.label" @update:model-value="(v: boolean) => setFeature(f.key, v)" />
      </div>
    </section>

    <!-- Triage -->
    <section class="space-y-4">
      <h3 class="font-medium text-highlighted">Triage</h3>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField label="Labels">
          <USelect v-model="draft.triage.labels" :items="[{ value: 'suggest', label: 'Suggest' }, { value: 'apply', label: 'Apply' }]" class="w-full" />
        </UFormField>
        <UFormField label="Urgency">
          <USelect v-model="draft.triage.urgency" :items="[{ value: 'suggest', label: 'Suggest' }, { value: 'apply', label: 'Apply' }]" class="w-full" />
        </UFormField>
      </div>
      <UFormField label="Duplicates" help="Reply only when the reporter can see the original: it's public, or theirs. They can say theirs is different.">
        <USelect
          v-model="draft.triage.duplicates"
          :items="[
            { value: 'off', label: 'Don’t look for duplicates' },
            { value: 'suggest', label: 'Suggest to the team' },
            { value: 'reply', label: 'Tell the reporter, and make them follow the original' },
          ]"
          class="w-full"
        />
      </UFormField>
      <UCheckbox v-model="draft.triage.spam" label="Flag possible spam (never acted on)" />
      <UFormField label="Guidance" hint="Optional" help="Tells triage how your team works, e.g. “Anything about invoices is billing.” Give labels descriptions too.">
        <UTextarea v-model="draft.triage.guide" :rows="3" maxlength="2000" class="w-full" />
      </UFormField>
    </section>

    <!-- Limits and usage -->
    <section class="space-y-4">
      <h3 class="font-medium text-highlighted">Limits and usage</h3>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField label="Tokens a day, for everyone" help="Past this, AI stops until midnight UTC.">
          <UInputNumber v-model="draft.limits.dailyTokens" :min="1000" :step="100000" class="w-full" />
        </UFormField>
        <UFormField label="Requests a day, per person" help="Summaries and writing help.">
          <UInputNumber v-model="draft.limits.perPersonDaily" :min="1" class="w-full" />
        </UFormField>
      </div>
      <UButton label="Save" :loading="saving" @click="save()" />
      <p class="text-sm text-muted">Today: {{ tokens(todayTokens) }} of {{ tokens(v.limits.dailyTokens) }} tokens.</p>
      <table class="w-full text-sm">
        <thead>
          <tr class="text-left text-muted">
            <th class="py-1 font-normal">Last 30 days</th>
            <th class="py-1 font-normal">Calls</th>
            <th class="py-1 font-normal">Failed</th>
            <th class="py-1 font-normal">Tokens</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in v.usage.month" :key="r.feature" class="border-t border-default">
            <td class="py-1">{{ featureLabel(r.feature) }}</td>
            <td class="py-1">{{ r.calls }}</td>
            <td class="py-1">{{ r.failed }}</td>
            <td class="py-1">{{ tokens(r.tokens) }}</td>
          </tr>
          <tr v-if="!v.usage.month.length">
            <td colspan="4" class="py-1 text-muted">Nothing yet.</td>
          </tr>
        </tbody>
      </table>
      <p v-if="v.usage.suggestions.accepted + v.usage.suggestions.dismissed" class="text-sm text-muted">
        Suggestions: {{ v.usage.suggestions.accepted }} accepted, {{ v.usage.suggestions.dismissed }} dismissed.
      </p>
    </section>
  </div>
</template>
