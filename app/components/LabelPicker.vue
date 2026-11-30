<script setup lang="ts">
/** Picks workspace labels (shared by tickets and tasks). Staff can create one by typing a new name. */
const props = defineProps<{ modelValue: number[]; labels: LabelDTO[]; readonly?: boolean; loading?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [ids: number[]]; created: [label: LabelDTO] }>()
const toast = useToast()

const items = computed(() => props.labels.map((l) => ({ label: l.name, value: l.id, color: l.color, description: l.description ?? undefined })))
const selected = computed(() => props.modelValue.map((id) => props.labels.find((l) => l.id === id)).filter((l): l is LabelDTO => !!l))

async function create(name: string) {
  try {
    const label = await $fetch<LabelDTO>('/api/labels', { method: 'POST', body: { name } })
    emit('created', label)
    emit('update:modelValue', [...props.modelValue, label.id])
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
</script>

<template>
  <span v-if="readonly" class="flex flex-wrap gap-1">
    <LabelChip v-for="label in selected" :key="label.id" :label="label" />
    <span v-if="!selected.length" class="text-muted">None</span>
  </span>
  <USelectMenu
    v-else
    :model-value="modelValue"
    :items="items"
    value-key="value"
    multiple
    :loading="loading"
    create-item
    class="w-full"
    :ui="{ base: 'h-auto min-h-8 py-1' }"
    :search-input="{ placeholder: 'Find or create a label…' }"
    aria-label="Labels"
    @update:model-value="(v: number[]) => emit('update:modelValue', v)"
    @create="create"
  >
    <span v-if="selected.length" class="flex flex-wrap gap-1">
      <LabelChip v-for="label in selected" :key="label.id" :label="label" />
    </span>
    <span v-else class="text-muted">Add labels</span>
    <template #item-leading="{ item }">
      <span class="ms-0.5 size-2 shrink-0 rounded-full" :class="color(item.color).dot" />
    </template>
  </USelectMenu>
</template>
