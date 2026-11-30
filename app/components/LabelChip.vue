<script setup lang="ts">
defineProps<{ label: Pick<LabelDTO, 'name' | 'color'> & { description?: string | null } }>()
</script>

<template>
  <span class="inline-flex items-center gap-1 rounded-full px-1.5 py-px text-xs ring ring-inset ring-default" :title="label.description ?? undefined">
    <span class="size-1.5 rounded-full" :class="color(label.color).dot" />
    {{ label.name }}
  </span>
</template>
