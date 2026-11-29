<script setup lang="ts">
/** Draws a card an app answered with (server/utils/extensions.ts): Ticketer's own components, never the app's code. */
export interface AppCardBlock {
  type: string
  [key: string]: unknown
}
const props = defineProps<{ card: { title?: string; blocks: AppCardBlock[] }; busy?: string | null }>()
const emit = defineEmits<{ button: [action: string, values: Record<string, string | boolean>]; submit: [values: Record<string, string | boolean>] }>()

const values = reactive<Record<string, string | boolean>>({})
watch(
  () => props.card,
  (card) => {
    for (const key of Object.keys(values)) delete values[key]
    for (const b of card.blocks) {
      if (['input', 'textarea', 'select'].includes(b.type)) values[b.name as string] = (b.value as string | undefined) ?? ''
      if (b.type === 'checkbox') values[b.name as string] = !!b.value
    }
  },
  { immediate: true, deep: true },
)
const hasForm = computed(() => props.card.blocks.some((b) => ['input', 'textarea', 'select', 'checkbox'].includes(b.type)))
const hasButtons = computed(() => props.card.blocks.some((b) => b.type === 'actions'))
const asItems = (b: AppCardBlock) => b.items as Record<string, string>[]
const asOptions = (b: AppCardBlock) => (b.options as { label: string; value: string }[]).map((o) => ({ label: o.label, value: o.value }))
const buttonColor = (style: string) => (style === 'primary' ? 'primary' : style === 'danger' ? 'error' : 'neutral')
</script>

<template>
  <form class="space-y-3 text-sm" @submit.prevent="emit('submit', { ...values })">
    <p v-if="card.title" class="font-medium text-highlighted">{{ card.title }}</p>
    <template v-for="(b, i) in card.blocks" :key="i">
      <MDC v-if="b.type === 'text'" :value="String(b.markdown)" :parser-options="userMarkdown" class="text-default [&>*:first-child]:mt-0 [&>*:last-child]:mb-0" />
      <dl v-else-if="b.type === 'fields'" class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <template v-for="(f, j) in asItems(b)" :key="j">
          <dt class="text-muted">{{ f.label }}</dt>
          <dd class="min-w-0 break-words text-default">{{ f.value }}</dd>
        </template>
      </dl>
      <ul v-else-if="b.type === 'list'" class="space-y-1">
        <li v-for="(item, j) in asItems(b)" :key="j" class="flex items-start gap-2">
          <component :is="item.url ? 'a' : 'span'" :href="item.url" target="_blank" rel="noopener noreferrer nofollow" class="min-w-0 flex-1" :class="item.url && 'hover:underline'">
            <span class="block truncate text-default">{{ item.title }}</span>
            <span v-if="item.subtitle" class="block truncate text-xs text-muted">{{ item.subtitle }}</span>
          </component>
          <UBadge v-if="item.status" :label="item.status" color="neutral" variant="subtle" size="sm" />
        </li>
      </ul>
      <UBadge v-else-if="b.type === 'badge'" :label="String(b.label)" :color="(b.color as 'neutral')" variant="subtle" />
      <USeparator v-else-if="b.type === 'divider'" />
      <img v-else-if="b.type === 'image'" :src="String(b.url)" :alt="String(b.alt ?? '')" class="max-h-48 rounded-md" referrerpolicy="no-referrer" loading="lazy" />
      <UFormField v-else-if="b.type === 'input'" :label="String(b.label)">
        <UInput v-model="(values[b.name as string] as string)" :placeholder="(b.placeholder as string | undefined)" class="w-full" />
      </UFormField>
      <UFormField v-else-if="b.type === 'textarea'" :label="String(b.label)">
        <UTextarea v-model="(values[b.name as string] as string)" :placeholder="(b.placeholder as string | undefined)" :rows="3" class="w-full" />
      </UFormField>
      <UFormField v-else-if="b.type === 'select'" :label="String(b.label)">
        <USelect v-model="(values[b.name as string] as string)" :items="asOptions(b)" class="w-full" />
      </UFormField>
      <UCheckbox v-else-if="b.type === 'checkbox'" v-model="(values[b.name as string] as boolean)" :label="String(b.label)" />
      <div v-else-if="b.type === 'actions'" class="flex flex-wrap gap-2">
        <UButton
          v-for="(btn, j) in asItems(b)"
          :key="j"
          :label="btn.label"
          :color="buttonColor(btn.style ?? 'neutral')"
          :variant="btn.style === 'primary' ? 'solid' : 'outline'"
          size="sm"
          :loading="busy === btn.action"
          @click="emit('button', btn.action!, { ...values })"
        />
      </div>
    </template>
    <div v-if="hasForm && !hasButtons" class="flex justify-end">
      <UButton type="submit" label="Send" size="sm" :loading="busy === 'submit'" />
    </div>
  </form>
</template>
