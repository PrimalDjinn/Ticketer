<script setup lang="ts">
/**
 * The page banner on a ticket or monitor (team only): while a page is open, who was paged and the buttons to
 * acknowledge or resolve it; once acknowledged, who has it; a held page, with **Page the team**. The timeline opens
 * from it. Updates live.
 */
const props = defineProps<{ subjectType: 'ticket' | 'monitor'; subjectId: number; label: string; urgent?: boolean }>()
const { staff } = useAccess()
const toast = useToast()
const pageTeamOpen = ref(false)
defineExpose({ pageTheTeam: () => (pageTeamOpen.value = true) })

const { data: pages, refresh } = await useFetch<PageDTO[]>('/api/pages', {
  query: computed(() => ({
    subjectType: props.subjectType,
    subjectId: String(props.subjectId),
    state: 'all',
    limit: 3,
  })),
  default: () => [],
})
const page = computed(() => pages.value.find((p) => p.state !== 'resolved') ?? null)
/** A page resolved in the last hour still shows, so people see how it ended. */
const recent = computed(() => {
  const p = pages.value[0]
  return p && p.state === 'resolved' && p.resolvedAt && Date.now() - new Date(p.resolvedAt).getTime() < 3600_000
    ? p
    : null
})
onRealtime('page.updated', (p) => {
  if (p.subject.type === props.subjectType && p.subject.id === String(props.subjectId)) refresh()
})
onRealtimeResync(() => refresh())

const acting = ref<string | null>(null)
async function act(action: 'ack' | 'resolve' | 'not-urgent') {
  if (!page.value) return
  acting.value = action
  try {
    await $fetch(`/api/pages/${page.value.id}/${action}`, { method: 'POST' })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
    await refresh()
  } finally {
    acting.value = null
  }
}

const timelineOpen = ref(false)
const timelineId = computed(() => (page.value ?? recent.value)?.id ?? null)
const VIA: Record<string, string> = {
  app: 'in Ticketer',
  telegram: 'via Telegram',
  link: 'from a link',
  system: 'by Ticketer',
}

const title = computed(() => {
  const p = page.value
  if (!p) return ''
  const sev = pageSeverityMeta[p.severity].label
  if (p.state === 'held') return `Not paged: ${String(p.decision.held ?? 'waiting for someone to decide')}`
  if (p.state === 'acknowledged')
    return `${sev} · acknowledged by ${p.acknowledgedBy?.name ?? 'someone'} ${VIA[p.acknowledgedVia ?? ''] ?? ''}`.trim()
  return `${sev} · paged ${p.people} ${p.people === 1 ? 'person' : 'people'}${p.step >= 2 ? ', then every admin' : ''} · not acknowledged yet`
})
const actions = computed(() => {
  const p = page.value
  const list: {
    label: string
    color?: 'neutral' | 'error' | 'success'
    variant?: 'outline' | 'soft' | 'ghost'
    loading?: boolean
    onClick: () => void
  }[] = []
  if (p && staff.value) {
    if (p.state === 'held')
      list.push({ label: 'Page the team', color: 'error', variant: 'soft', onClick: () => (pageTeamOpen.value = true) })
    if (p.state === 'open')
      list.push({
        label: 'Acknowledge',
        color: 'error',
        variant: 'soft',
        loading: acting.value === 'ack',
        onClick: () => act('ack'),
      })
    if (p.state !== 'held')
      list.push({
        label: 'Resolve',
        color: 'neutral',
        variant: 'outline',
        loading: acting.value === 'resolve',
        onClick: () => act('resolve'),
      })
    if (props.subjectType === 'ticket' && props.urgent)
      list.push({
        label: 'Not urgent',
        color: 'neutral',
        variant: 'ghost',
        loading: acting.value === 'not-urgent',
        onClick: () => act('not-urgent'),
      })
  }
  if (p)
    list.push({ label: 'Timeline', color: 'neutral', variant: 'ghost', onClick: () => (timelineOpen.value = true) })
  return list
})
</script>

<template>
  <div>
    <UAlert
      v-if="page"
      :color="page.state === 'open' ? 'error' : page.state === 'held' ? 'neutral' : 'warning'"
      variant="subtle"
      :icon="page.state === 'held' ? 'i-lucide-bell-off' : 'i-lucide-siren'"
      :title="title"
      :description="page.reason ? `Reason: ${page.reason}` : undefined"
      :actions="actions"
    />
    <UAlert
      v-else-if="recent"
      color="success"
      variant="subtle"
      icon="i-lucide-circle-check"
      :title="
        `Page resolved${recent.resolvedBy ? ` by ${recent.resolvedBy.name}` : ''} ${VIA[recent.resolvedVia ?? ''] ?? ''}`.trim()
      "
      :actions="[{ label: 'Timeline', color: 'neutral', variant: 'ghost', onClick: () => (timelineOpen = true) }]"
    />
    <PagingPageTeamModal
      v-model:open="pageTeamOpen"
      :subject-type="subjectType"
      :subject-id="subjectId"
      :label="label"
      @paged="refresh()"
    />
    <PagingTimeline v-model:open="timelineOpen" :page-id="timelineId" />
  </div>
</template>
