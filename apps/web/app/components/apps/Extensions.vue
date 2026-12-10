<script setup lang="ts">
/**
 * App panels and actions on a ticket, task or support chat (server/utils/extensions.ts). Panels load when the page
 * opens; actions sit in an Apps menu and may answer with a card shown in a dialog.
 */
const props = defineProps<{ subject: 'ticket' | 'task' | 'conversation'; id: number; canAct?: boolean }>()
const emit = defineEmits<{ refresh: [] }>()

interface ExtensionView {
  appId: string
  appName: string
  iconUrl: string | null
  type: 'action' | 'panel'
  key: string
  label: string
}
interface Result {
  card: { title?: string; blocks: { type: string; [k: string]: unknown }[] } | null
  toast: { title: string; description?: string; color: 'success' | 'error' | 'warning' | 'info' | 'neutral' } | null
  openUrl: string | null
  refresh: boolean
}

const toast = useToast()
const { data: extensions } = useFetch<ExtensionView[]>('/api/extensions', { lazy: true, key: `extensions-${props.subject}`, getCachedData: keepAcrossPages, query: { subject: props.subject }, default: () => [] })
const panels = computed(() => extensions.value.filter((x) => x.type === 'panel'))
const actions = computed(() => extensions.value.filter((x) => x.type === 'action'))

async function run(ext: ExtensionView, type: 'panel' | 'action' | 'button' | 'submit', extra: { action?: string; values?: Record<string, string | boolean> } = {}) {
  return $fetch<Result>('/api/extensions/run', { method: 'POST', body: { appId: ext.appId, key: ext.key, type, subject: { type: props.subject, id: props.id }, ...extra } })
}
function apply(result: Result) {
  if (result.toast) toast.add({ title: result.toast.title, description: result.toast.description, color: result.toast.color })
  if (result.openUrl) window.open(result.openUrl, '_blank', 'noopener,noreferrer')
  if (result.refresh) emit('refresh')
}

// --- panels -------------------------------------------------------------------------------------------------------
const panelState = reactive<Record<string, { card: Result['card']; error: string | null; busy: string | null }>>({})
const panelKey = (x: ExtensionView) => `${x.appId}:${x.key}`
async function loadPanel(x: ExtensionView) {
  panelState[panelKey(x)] = { card: panelState[panelKey(x)]?.card ?? null, error: null, busy: null }
  try {
    const result = await run(x, 'panel')
    panelState[panelKey(x)]!.card = result.card
    apply(result)
  } catch (e) {
    panelState[panelKey(x)]!.error = errorMessage(e, `Couldn't load ${x.appName}`)
  }
}
async function panelButton(x: ExtensionView, action: string, values: Record<string, string | boolean>, type: 'button' | 'submit' = 'button') {
  const state = panelState[panelKey(x)]!
  state.busy = type === 'submit' ? 'submit' : action
  try {
    const result = await run(x, type, { action, values })
    if (result.card) state.card = result.card
    apply(result)
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    state.busy = null
  }
}
onMounted(() => panels.value.forEach(loadPanel))
watch(() => props.id, () => panels.value.forEach(loadPanel))

// --- actions --------------------------------------------------------------------------------------------------------
const dialog = ref<{ ext: ExtensionView; card: NonNullable<Result['card']>; busy: string | null } | null>(null)
const dialogOpen = computed({ get: () => !!dialog.value, set: (v) => !v && (dialog.value = null) })
async function startAction(x: ExtensionView) {
  try {
    const result = await run(x, 'action')
    apply(result)
    if (result.card) dialog.value = { ext: x, card: result.card, busy: null }
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
async function dialogAnswer(type: 'button' | 'submit', action: string | undefined, values: Record<string, string | boolean>) {
  if (!dialog.value) return
  dialog.value.busy = type === 'submit' ? 'submit' : action ?? null
  try {
    const result = await run(dialog.value.ext, type, { action, values })
    apply(result)
    if (result.card) dialog.value = { ...dialog.value, card: result.card, busy: null }
    else dialog.value = null
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
    if (dialog.value) dialog.value.busy = null
  }
}
const actionItems = computed(() => actions.value.map((x) => ({ label: x.label, avatar: x.iconUrl ? { src: x.iconUrl } : undefined, icon: x.iconUrl ? undefined : 'i-lucide-blocks', suffix: x.appName, onSelect: () => startAction(x) })))
</script>

<template>
  <div v-if="extensions.length" class="space-y-3">
    <UDropdownMenu v-if="canAct && actions.length" :items="actionItems" :content="{ align: 'start' }">
      <UButton icon="i-lucide-blocks" label="Apps" color="neutral" variant="outline" size="sm" trailing-icon="i-lucide-chevron-down" block />
    </UDropdownMenu>

    <div v-for="x in panels" :key="panelKey(x)" class="rounded-lg border border-default p-3">
      <p class="mb-2 flex items-center gap-2 text-xs font-medium text-muted">
        <img v-if="x.iconUrl" :src="x.iconUrl" alt="" class="size-4 rounded-sm" referrerpolicy="no-referrer" />
        <UIcon v-else name="i-lucide-blocks" class="size-4" />
        {{ x.label }} <span class="text-dimmed">· {{ x.appName }}</span>
      </p>
      <p v-if="panelState[panelKey(x)]?.error" class="text-sm text-muted">{{ panelState[panelKey(x)]?.error }}</p>
      <AppsCard
        v-else-if="panelState[panelKey(x)]?.card"
        :card="panelState[panelKey(x)]!.card!"
        :busy="panelState[panelKey(x)]?.busy"
        @button="(action, values) => panelButton(x, action, values)"
        @submit="(values) => panelButton(x, 'submit', values, 'submit')"
      />
      <USkeleton v-else class="h-10 w-full" />
    </div>

    <UModal v-model:open="dialogOpen" :title="dialog?.ext.label" :description="dialog ? `From ${dialog.ext.appName}` : undefined">
      <template #body>
        <AppsCard
          v-if="dialog"
          :card="dialog.card"
          :busy="dialog.busy"
          @button="(action, values) => dialogAnswer('button', action, values)"
          @submit="(values) => dialogAnswer('submit', undefined, values)"
        />
      </template>
    </UModal>
  </div>
</template>
