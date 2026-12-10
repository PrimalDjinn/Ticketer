<script setup lang="ts">
/** Where a task came from: the support ticket it was made from and the conversation that ticket was opened from. */
defineProps<{ support: TaskSupportDTO }>()
</script>

<template>
  <section class="space-y-2" aria-labelledby="support-heading">
    <h2 id="support-heading" class="text-sm font-semibold text-highlighted">Support</h2>
    <ul class="divide-y divide-default overflow-hidden rounded-lg border border-default text-sm">
      <li>
        <NuxtLink :to="`/tickets/${support.ticket.id}`" class="flex items-center gap-2 px-3 py-2 hover:bg-elevated/50">
          <UIcon name="i-lucide-life-buoy" class="size-4 shrink-0 text-muted" />
          <span class="font-mono text-xs text-muted">#{{ shortRef(support.ticket.reference) }}</span>
          <span class="min-w-0 flex-1 truncate text-default">{{ support.ticket.title }}</span>
          <TicketStatusBadge :status="support.ticket.status" />
        </NuxtLink>
      </li>
      <li v-if="support.conversation">
        <NuxtLink :to="`/conversations?c=${support.conversation.id}`" class="flex items-center gap-2 px-3 py-2 hover:bg-elevated/50">
          <UIcon name="i-lucide-messages-square" class="size-4 shrink-0 text-muted" />
          <span class="min-w-0 flex-1 truncate text-default">Conversation with {{ support.conversation.customerName }}</span>
          <UBadge :label="support.conversation.status === 'open' ? 'Open' : 'Closed'" size="sm" :color="support.conversation.status === 'open' ? 'info' : 'neutral'" variant="subtle" />
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
