<script setup lang="ts">
/**
 * Duplicates around a ticket (rfcs/0002-ai.md): a banner when it may be the same as another ticket, and, with
 * `footnote`, the tickets marked as duplicates of this one. Each viewer only sees tickets they're allowed to see.
 */
const props = defineProps<{ ticketId: number; footnote?: boolean }>()
const toast = useToast()
const { data, refresh } = useFetch<TicketDuplicatesDTO>(() => `/api/tickets/${props.ticketId}/duplicates`, {
  lazy: true,
  key: `duplicates-${props.ticketId}`,
  default: () => ({ duplicateOf: [], duplicates: [] }),
})
onRealtime('ticket.duplicates', ({ ticketIds }) => ticketIds.includes(props.ticketId) && refresh())
onRealtime('comment.created', (c) => c.ticketId === props.ticketId && refresh())

const busy = ref<number | null>(null)
async function act(id: number, action: 'link' | 'reject') {
  busy.value = id
  try {
    data.value = await $fetch<TicketDuplicatesDTO>(`/api/tickets/${props.ticketId}/duplicates/${id}/${action}`, { method: 'POST' })
    if (action === 'reject') toast.add({ title: 'Thanks. The team will look at your ticket separately.', color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    busy.value = null
  }
}
const pct = (c: number | null) => (c === null ? '' : ` · ${Math.round(c * 100)}%`)
</script>

<template>
  <div v-if="!footnote && data.duplicateOf.length" class="space-y-2">
    <UAlert
      v-for="d in data.duplicateOf"
      :key="d.id"
      :color="d.state === 'linked' ? 'info' : 'neutral'"
      variant="subtle"
      icon="i-lucide-copy"
      :title="d.state === 'linked' ? 'Same problem as another ticket' : `Possible duplicate${pct(d.confidence)}`"
    >
      <template #description>
        <NuxtLink :to="d.ticket.link" class="font-medium underline">{{ d.ticket.title }}</NuxtLink>
        <span class="text-muted"> · {{ d.ticket.status }}</span>
        <span v-if="d.source === 'ai'" class="text-muted"> · found by AI</span>
      </template>
      <template #actions>
        <UButton v-if="d.state === 'suggested' && d.canReject" size="xs" label="Link as duplicate" :loading="busy === d.id" @click="act(d.id, 'link')" />
        <UButton
          v-if="d.canReject"
          size="xs"
          color="neutral"
          variant="outline"
          :label="d.state === 'suggested' ? 'Dismiss' : 'This is a different problem'"
          :loading="busy === d.id"
          @click="act(d.id, 'reject')"
        />
      </template>
    </UAlert>
  </div>
  <section v-else-if="footnote && data.duplicates.length" class="border-t border-default pt-4 text-sm" aria-label="Possible duplicates">
    <p class="mb-1 font-medium text-muted">Possible duplicates</p>
    <ul class="space-y-1">
      <li v-for="t in data.duplicates" :key="t.id" class="flex items-center gap-2">
        <UIcon name="i-lucide-copy" class="size-4 text-dimmed" />
        <NuxtLink :to="t.link" class="truncate hover:underline">{{ t.title }}</NuxtLink>
        <span class="text-xs text-dimmed">{{ t.status }}</span>
      </li>
    </ul>
  </section>
</template>
