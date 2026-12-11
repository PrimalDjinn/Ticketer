<script setup lang="ts">
/** Paging (the team, pages/paging.vue): open and recent pages, with their timelines. `?page=<id>` opens one. */
const route = useRoute()
const { staff } = useAccess()
const toast = useToast()
const filter = ref<'active' | 'all'>('active')
const { data: pages, refresh } = await useFetch<PageDTO[]>('/api/pages', {
  query: computed(() => ({ state: filter.value, limit: 50 })),
  default: () => [],
})
onRealtime('page.updated', () => refresh())
onRealtimeResync(() => refresh())

const timelineId = ref<string | null>(typeof route.query.page === 'string' ? route.query.page : null)
const timelineOpen = ref(!!timelineId.value)
function show(p: PageDTO) {
  timelineId.value = p.id
  timelineOpen.value = true
}
const acting = ref<string | null>(null)
async function act(p: PageDTO, action: 'ack' | 'resolve') {
  acting.value = `${p.id}:${action}`
  try {
    await $fetch(`/api/pages/${p.id}/${action}`, { method: 'POST' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    acting.value = null
    await refresh()
  }
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-sm text-muted">
        A page is something that needs a person now: an urgent ticket, a monitor down, or someone pressing
        <strong>Page the team</strong>. It repeats until someone acknowledges it.
      </p>
      <USelect
        v-model="filter"
        :items="[
          { value: 'active', label: 'Not resolved' },
          { value: 'all', label: 'All, newest first' },
        ]"
        size="sm"
        class="w-48"
        aria-label="Which pages"
      />
    </div>
    <UEmpty
      v-if="!pages.length"
      icon="i-lucide-siren"
      :title="filter === 'active' ? 'Nothing needs anyone right now' : 'No pages yet'"
      description="Set what pages you, and connect Telegram or ntfy, under Account > Paging."
    />
    <div v-for="p in pages" :key="p.id" class="flex flex-wrap items-center gap-3 rounded-lg border border-default p-3">
      <UBadge
        :color="p.severity === 'critical' ? 'error' : 'warning'"
        variant="soft"
        :label="pageSeverityMeta[p.severity].label"
      />
      <div class="min-w-0 flex-1">
        <NuxtLink :to="p.subject.link" class="block truncate font-medium text-highlighted hover:underline">{{
          p.subject.label
        }}</NuxtLink>
        <p class="text-xs text-muted">
          <UBadge
            :color="pageStateMeta[p.state].color"
            variant="subtle"
            size="sm"
            :label="pageStateMeta[p.state].label"
          />
          <NuxtTime :datetime="p.createdAt" relative class="ml-1" />
          <template v-if="p.state !== 'held'"> · {{ p.people }} {{ p.people === 1 ? 'person' : 'people' }}</template>
          <template v-if="p.step >= 2"> · escalated</template>
          <template v-if="p.acknowledgedBy"> · acknowledged by {{ p.acknowledgedBy.name }}</template>
          <template v-if="p.source === 'manual' && p.openedBy"> · paged by {{ p.openedBy.name }}</template>
        </p>
      </div>
      <!-- Phones: the actions get their own row, so the page's description keeps its width. -->
      <div class="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      <UButton
        v-if="staff && p.state === 'open'"
        size="sm"
        color="error"
        variant="soft"
        label="Acknowledge"
        class="max-sm:min-h-11"
        :loading="acting === `${p.id}:ack`"
        @click="act(p, 'ack')"
      />
      <UButton
        v-if="staff && (p.state === 'open' || p.state === 'acknowledged')"
        size="sm"
        color="neutral"
        variant="outline"
        label="Resolve"
        class="max-sm:min-h-11"
        :loading="acting === `${p.id}:resolve`"
        @click="act(p, 'resolve')"
      />
      <UButton size="sm" color="neutral" variant="ghost" label="Timeline" class="max-sm:min-h-11" @click="show(p)" />
      </div>
    </div>
    <PagingTimeline v-model:open="timelineOpen" :page-id="timelineId" />
  </div>
</template>
