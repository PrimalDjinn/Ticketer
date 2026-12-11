<script setup lang="ts">
/**
 * Each page's top bar: title, the page's own actions (#right), then direct messages (the team) or the support chat
 * (everyone else) and notifications. Notifications live only here, with a count. The live-updates dot shows only
 * while it isn't connected.
 */
defineProps<{ title: string }>()

const { unread } = useNotifications()
const open = useState('notifications-open', () => false)
const { status } = useRealtime()
const count = computed(() => unread.value)

// Nothing while connected or still starting up (idle, first connection): only a lost connection is worth a mark.
const trouble = computed(() =>
  status.value === 'reconnecting'
    ? { dot: 'bg-warning animate-pulse', label: 'Reconnecting…' }
    : status.value === 'closed'
      ? { dot: 'bg-dimmed', label: 'Live updates off: refresh to see changes' }
      : null,
)
</script>

<template>
  <!-- The phone menu button, at least 44 px to tap. -->
  <UDashboardNavbar :title="title" :toggle="{ class: 'max-lg:size-11 max-lg:justify-center' }">
    <template #leading>
      <UDashboardSidebarCollapse />
    </template>
    <template v-if="$slots.title" #title>
      <slot name="title" />
    </template>
    <template #right>
      <IntegrationsBackLink class="hidden sm:flex" />
      <slot name="right" />
      <ClientOnly>
        <UTooltip v-if="trouble" :text="trouble.label">
          <span class="grid size-8 place-items-center" role="status" :aria-label="trouble.label">
            <span class="size-2 rounded-full" :class="trouble.dot" />
          </span>
        </UTooltip>
      </ClientOnly>
      <ClientOnly>
        <ChatWidget variant="inline" />
      </ClientOnly>
      <UTooltip text="Notifications" :kbds="['g', 'n']">
        <UButton color="neutral" variant="ghost" square :aria-label="count ? `Notifications, ${count} unread` : 'Notifications'" class="max-sm:size-11 max-sm:justify-center" @click="open = true">
          <!-- Neutral: red is kept for urgent operational states (a service down, a page). -->
          <UChip :show="count > 0" :text="count > 99 ? '99+' : count" color="neutral" size="3xl" inset>
            <UIcon name="i-lucide-bell" class="size-5 shrink-0" />
          </UChip>
        </UButton>
      </UTooltip>
    </template>
  </UDashboardNavbar>
</template>
