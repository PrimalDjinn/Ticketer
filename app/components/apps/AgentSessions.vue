<script setup lang="ts">
/**
 * Agent sessions on a ticket or task (server/utils/agents.ts): what an app assigned or @mentioned here is doing. Its
 * questions and answers also appear as comments; this shows the steps in between. Updates arrive in real time.
 */
const props = defineProps<{ subject: 'ticket' | 'task'; id: number; canStop?: boolean }>()

const toast = useToast()
const { data: sessions } = useFetch<AgentSessionDTO[]>(() => `/api/${props.subject}s/${props.id}/agent-sessions`, { lazy: true, default: () => [] })
onRealtime('agent.session.updated', (s) => {
  if (s.subject.type !== props.subject || s.subject.id !== props.id) return
  replace(s)
})
// useFetch data is a shallow ref: replace the array rather than changing it in place.
function replace(s: AgentSessionDTO) {
  sessions.value = sessions.value.some((x) => x.id === s.id) ? sessions.value.map((x) => (x.id === s.id ? s : x)) : [s, ...sessions.value]
}

const STATE: Record<AgentSessionDTO['state'], { label: string; color: 'neutral' | 'info' | 'warning' | 'success' | 'error'; icon: string }> = {
  pending: { label: 'Starting', color: 'neutral', icon: 'i-lucide-loader' },
  active: { label: 'Working', color: 'info', icon: 'i-lucide-loader-circle' },
  awaiting_input: { label: 'Needs an answer', color: 'warning', icon: 'i-lucide-message-circle-question' },
  complete: { label: 'Done', color: 'success', icon: 'i-lucide-check' },
  error: { label: 'Stopped', color: 'error', icon: 'i-lucide-circle-x' },
}
const ACTIVITY: Record<AgentSessionDTO['activities'][number]['type'], string> = {
  prompt: 'i-lucide-message-square',
  thought: 'i-lucide-brain',
  action: 'i-lucide-zap',
  elicitation: 'i-lucide-message-circle-question',
  response: 'i-lucide-message-square-check',
  error: 'i-lucide-circle-alert',
}
const open = (s: AgentSessionDTO) => ['pending', 'active', 'awaiting_input'].includes(s.state)
const stopping = ref<string | null>(null)
async function stop(s: AgentSessionDTO) {
  stopping.value = s.id
  try {
    replace(await $fetch<AgentSessionDTO>(`/api/agent-sessions/${s.id}/stop`, { method: 'POST' }))
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    stopping.value = null
  }
}
</script>

<template>
  <section v-if="sessions.length" class="space-y-3" aria-label="Agents">
    <details v-for="s in sessions" :key="s.id" class="group rounded-lg border border-default" :open="open(s)">
      <summary class="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm">
        <UIcon name="i-lucide-bot" class="size-4 text-muted" />
        <span class="min-w-0 flex-1 truncate font-medium text-highlighted">{{ s.app.name ?? 'Removed app' }}</span>
        <UBadge :label="STATE[s.state].label" :color="STATE[s.state].color" :icon="STATE[s.state].icon" variant="subtle" size="sm" :ui="{ leadingIcon: s.state === 'active' ? 'animate-spin' : '' }" />
        <UIcon name="i-lucide-chevron-down" class="size-4 text-dimmed transition group-open:rotate-180" />
      </summary>
      <ol class="space-y-2 border-t border-default px-3 py-2">
        <li v-for="a in s.activities" :key="a.id" class="flex gap-2 text-sm">
          <UIcon :name="ACTIVITY[a.type]" class="mt-0.5 size-4 shrink-0" :class="a.type === 'error' ? 'text-error' : 'text-dimmed'" />
          <div class="min-w-0 flex-1">
            <p v-if="a.type === 'prompt'" class="text-xs text-muted">{{ a.authorName ?? 'Someone' }}</p>
            <MDC :value="a.body" :parser-options="userMarkdown" class="break-words [&>*:first-child]:mt-0 [&>*:last-child]:mb-0" :class="a.type === 'thought' ? 'text-muted italic' : 'text-default'" />
          </div>
        </li>
        <li v-if="!s.activities.length" class="text-sm text-muted">Waiting for {{ s.app.name ?? 'the app' }} to start…</li>
      </ol>
      <div v-if="s.externalUrl || (canStop && open(s))" class="flex flex-wrap gap-2 border-t border-default px-3 py-2">
        <UButton v-if="s.externalUrl" :to="s.externalUrl" target="_blank" rel="noopener noreferrer" label="Open in app" icon="i-lucide-external-link" size="xs" color="neutral" variant="ghost" />
        <UButton v-if="canStop && open(s)" label="Stop" icon="i-lucide-square" size="xs" color="error" variant="ghost" :loading="stopping === s.id" @click="stop(s)" />
      </div>
    </details>
  </section>
</template>
