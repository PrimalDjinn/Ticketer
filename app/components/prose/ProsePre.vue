<script setup lang="ts">
import DefaultPre from '@nuxt/ui/components/prose/Pre.vue'

const props = defineProps<{ code?: string; language?: string; filename?: string; highlights?: number[]; meta?: string }>()
</script>

<template>
  <MarkdownMermaid v-if="props.language?.toLowerCase() === 'mermaid'" :code="props.code ?? ''" />
  <DefaultPre v-else v-bind="props"><slot /></DefaultPre>
</template>
