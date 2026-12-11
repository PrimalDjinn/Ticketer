<script setup lang="ts">
/**
 * The one alert at the top of the team's Home: the first page nobody has acknowledged (critical first, then pages that
 * reached you, then the oldest), how many others wait, and services that are down without a page of their own.
 * Admins and members acknowledge it here in one click; viewers open Paging. Nothing to say: nothing shown.
 */
const props = defineProps<{ pages: QueuePage[]; total: number; down: { id: number; name: string }[] }>()
const emit = defineEmits<{ changed: [] }>()
const { staff } = useAccess()
const toast = useToast()

const first = computed(() => props.pages[0] ?? null)
const others = computed(() => Math.max(0, props.total - 1))
const downText = computed(() => {
  const names = props.down.map((m) => m.name)
  if (!names.length) return ''
  if (names.length === 1) return `${names[0]} is down.`
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names.at(-1)} are down.`
  return `${names.length} services are down.`
})

const acting = ref(false)
async function acknowledge() {
  const page = first.value
  if (!page) return
  acting.value = true
  try {
    await $fetch(`/api/pages/${page.id}/ack`, { method: 'POST' })
    toast.add({ title: `Acknowledged: ${page.subject.label}`, icon: 'i-lucide-check', color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    acting.value = false
    emit('changed')
  }
}
</script>

<template>
  <div
    v-if="first || down.length"
    role="alert"
    class="flex flex-wrap items-start gap-x-4 gap-y-3 rounded-[10px] border border-error/40 bg-error/10 px-4 py-3"
    data-page-alert
  >
    <UIcon :name="first ? 'i-lucide-siren' : 'i-lucide-circle-x'" class="mt-0.5 size-5 shrink-0 text-error" />
    <div class="min-w-0 flex-1 basis-[calc(100%-2.5rem)] text-sm sm:basis-0">
      <template v-if="first">
        <p class="font-semibold text-error">
          {{ first.subject.label }}: nobody has acknowledged
          <span class="sr-only">this page</span>
        </p>
        <p class="text-error/90">
          {{ pageSeverityMeta[first.severity].label }} page,
          <NuxtTime :datetime="first.createdAt" relative />
          <template v-if="first.delivery === 'sent'"> · sent to your paging channel</template>
          <template v-else-if="first.delivery === 'pending'"> · your delivery is pending</template>
          <template v-else-if="first.delivery === 'held'"> · your delivery is held</template>
          <template v-else-if="first.delivery === 'failed'"> · your delivery failed</template>
          <template v-if="first.reason"> · {{ first.reason }}</template>
          <template v-if="others"> · {{ others }} more {{ others === 1 ? 'page waits' : 'pages wait' }}</template>
          <template v-if="downText"> · Also: {{ downText }}</template>
        </p>
      </template>
      <p v-else class="font-semibold text-error">{{ downText }}</p>
    </div>
    <!-- On phones the actions get their own row, under the text. -->
    <div class="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:pl-9">
      <UButton
        v-if="first && staff"
        color="error"
        label="Acknowledge"
        :aria-label="`Acknowledge the page about ${first.subject.label}`"
        :loading="acting"
        class="max-sm:min-h-11"
        @click="acknowledge"
      />
      <UButton
        v-if="first"
        :to="others ? '/paging' : `/paging?page=${first.id}`"
        color="error"
        :variant="staff ? 'ghost' : 'outline'"
        :label="others ? 'Open Paging' : 'Timeline'"
        class="max-sm:min-h-11"
      />
      <UButton v-else to="/monitoring" color="error" variant="outline" label="Monitoring" class="max-sm:min-h-11" />
    </div>
  </div>
</template>
