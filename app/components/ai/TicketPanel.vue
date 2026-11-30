<script setup lang="ts">
/**
 * AI on a ticket, for the team (rfcs/0002-ai.md): triage suggestions to accept or dismiss, and a summary on request.
 * Accepting applies the change as the person, like picking it by hand.
 */
const props = defineProps<{ ticket: TicketDTO; labels: LabelDTO[]; canEdit: boolean }>()
const emit = defineEmits<{ updated: [ticket: TicketDTO] }>()
const toast = useToast()

const { data: status } = useFetch<AiStatusDTO>('/api/ai/status', { lazy: true, key: 'ai-status', getCachedData: keepAcrossPages, default: () => ({ summaries: false, writing: false, triage: false }) })
const { data: suggestions } = useFetch<AiSuggestionDTO[]>(() => `/api/ai/tickets/${props.ticket.id}/suggestions`, { lazy: true, default: () => [] })
const { data: summary, execute: loadSummary } = useFetch<{ body: string; createdAt: string } | null>(() => `/api/ai/tickets/${props.ticket.id}/summary`, {
  lazy: true,
  default: () => null,
  immediate: false,
})
// The cached summary, once we know summaries are on.
watch(() => status.value.summaries, (on) => on && loadSummary(), { immediate: true })
onRealtime('ai.suggestions', (s) => s.ticketId === props.ticket.id && (suggestions.value = s.suggestions))

const pending = computed(() => suggestions.value.filter((s) => s.state === 'pending'))
const applied = computed(() => suggestions.value.filter((s) => s.state === 'applied' && s.field !== 'spam'))
const spam = computed(() => pending.value.find((s) => s.field === 'spam'))
const proposals = computed(() => pending.value.filter((s) => s.field !== 'spam'))
const labelName = (id: number) => props.labels.find((l) => l.id === id)?.name ?? 'a removed label'
const percent = (c: number | null) => (c === null ? '' : ` · ${Math.round(c * 100)}%`)
function describe(s: AiSuggestionDTO) {
  if (s.field === 'labels') return `Label: ${(s.value as number[]).map(labelName).join(', ')}`
  if (s.field === 'urgency') return `Urgency: ${urgencyMeta[s.value as TicketUrgency]?.label ?? s.value}`
  return 'Possible spam'
}

const busy = ref<number | null>(null)
async function decide(s: AiSuggestionDTO, state: 'accepted' | 'dismissed') {
  busy.value = s.id
  try {
    if (state === 'accepted') {
      const body =
        s.field === 'labels' ? { labelIds: [...new Set([...props.ticket.labelIds, ...(s.value as number[])])] } : s.field === 'urgency' ? { urgency: s.value } : null
      if (body) emit('updated', await $fetch<TicketDTO>(`/api/tickets/${props.ticket.id}`, { method: 'PATCH', body }))
    }
    suggestions.value = await $fetch<AiSuggestionDTO[]>(`/api/ai/suggestions/${s.id}`, { method: 'POST', body: { state } })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

const summarising = ref(false)
async function summarise(refresh = false) {
  summarising.value = true
  try {
    summary.value = await $fetch<{ body: string; createdAt: string }>(`/api/ai/tickets/${props.ticket.id}/summary`, { method: 'POST', body: { refresh } })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    summarising.value = false
  }
}
const visible = computed(() => status.value.summaries || suggestions.value.length > 0)
</script>

<template>
  <UCard v-if="visible" variant="subtle">
    <div class="space-y-4 text-sm">
      <p class="flex items-center gap-2 font-medium text-highlighted">
        <UIcon name="i-lucide-sparkles" class="size-4 text-primary" />
        AI
      </p>

      <UAlert v-if="spam" color="warning" variant="subtle" icon="i-lucide-shield-alert" :title="`Possible spam${percent(spam.confidence)}`">
        <template v-if="canEdit" #actions>
          <UButton size="xs" color="neutral" variant="outline" label="Not spam" :loading="busy === spam.id" @click="decide(spam, 'dismissed')" />
        </template>
      </UAlert>

      <ul v-if="proposals.length" class="space-y-2" aria-label="AI suggestions">
        <li v-for="s in proposals" :key="s.id" class="flex flex-wrap items-center gap-2">
          <span class="min-w-0 flex-1 text-default">{{ describe(s) }}<span class="text-dimmed">{{ percent(s.confidence) }}</span></span>
          <template v-if="canEdit">
            <UButton size="xs" label="Accept" :loading="busy === s.id" @click="decide(s, 'accepted')" />
            <UButton size="xs" color="neutral" variant="ghost" label="Dismiss" :disabled="busy === s.id" @click="decide(s, 'dismissed')" />
          </template>
        </li>
      </ul>
      <p v-for="s in applied" :key="s.id" class="text-xs text-muted">{{ describe(s) }} was applied by AI{{ percent(s.confidence) }}.</p>

      <div v-if="status.summaries" class="space-y-2">
        <MDC v-if="summary" :value="summary.body" :parser-options="userMarkdown" class="text-default [&>*:first-child]:mt-0 [&>*:last-child]:mb-0" />
        <div class="flex items-center gap-2">
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-text-quote"
            :label="summary ? 'Update summary' : 'Summarise'"
            :loading="summarising"
            @click="summarise(!!summary)"
          />
          <span v-if="summary" class="text-xs text-dimmed">AI summary · <NuxtTime :datetime="summary.createdAt" relative /></span>
        </div>
      </div>
    </div>
  </UCard>
</template>
