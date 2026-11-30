<script setup lang="ts">
/** A ticket's status as a pill: a dot and a label on a faint tint of the status colour. */
const props = defineProps<{ status: TicketStatus; size?: 'sm' | 'md' }>()
const meta = computed(() => statusMeta[props.status])
const TONE: Record<string, string> = {
  info: 'bg-info/10 text-info',
  warning: 'bg-warning/12 text-amber-700 dark:text-warning',
  success: 'bg-success/10 text-green-700 dark:text-success',
  neutral: 'bg-elevated text-muted',
  error: 'bg-error/10 text-error',
}
</script>

<template>
  <span class="status-pill whitespace-nowrap" :class="[TONE[meta.color] ?? TONE.neutral, size === 'sm' ? 'text-[11px]' : 'text-xs']">{{ meta.label }}</span>
</template>
