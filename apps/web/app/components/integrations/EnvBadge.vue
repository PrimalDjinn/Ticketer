<script setup lang="ts">
/** Marks a setting pinned by an environment variable, or (managed mode) by the hosting service: read-only in Settings. */
defineProps<{ name: string; managedBy?: string | null }>()
</script>

<template>
  <UTooltip v-if="managedBy" :text="`Provided by ${managedBy} for this workspace.`">
    <UBadge color="neutral" variant="subtle" size="sm" icon="i-lucide-lock" :label="`Managed by ${managedBy}`" />
  </UTooltip>
  <UTooltip v-else :text="`Set by the server environment (${name}); change it there.`">
    <UBadge color="neutral" variant="subtle" size="sm" icon="i-lucide-lock" :label="name" class="font-mono" />
  </UTooltip>
</template>
