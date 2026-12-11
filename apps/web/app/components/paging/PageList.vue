<script setup lang="ts">
/**
 * Paging (the team, pages/paging.vue): pages waiting for someone (the default, critical first), not resolved, or all,
 * with their timelines. The open timeline follows `?page=<id>` both ways: a link (even a second one while Paging is
 * open) opens it, opening one adds it to the history, and Back or closing removes it.
 */
const route = useRoute()
const router = useRouter()
const { staff } = useAccess()
const toast = useToast()
type View = 'waiting' | 'active' | 'all'
const VIEWS: { value: View; label: string; empty: string }[] = [
  { value: 'waiting', label: 'Needs acknowledgement', empty: 'Nothing is waiting for anyone' },
  { value: 'active', label: 'Not resolved', empty: 'Nothing needs anyone right now' },
  { value: 'all', label: 'All, newest first', empty: 'No pages yet' },
]
const filter = ref<View>('waiting')
// Load more asks for a longer list, so a refresh (realtime, Try again) keeps everything shown.
const PAGE = 50
const limit = ref(PAGE)
const fetched = await useFetch<PageDTO[]>('/api/pages', {
  key: 'paging-list',
  query: computed(() => ({ state: filter.value, limit: limit.value })),
})
const { refresh } = fetched
const { items: pages, loading, failed, stale, empty, reset } = useKeptList(fetched)
// Another view is another question: skeletons, not the last view's pages.
watch(filter, () => {
  limit.value = PAGE
  reset()
})
const more = computed(() => pages.value.length >= limit.value && limit.value < 500)
const loadingMore = computed(() => fetched.status.value === 'pending' && pages.value.length > 0)
onRealtime('page.updated', () => refresh())
onRealtimeResync(() => refresh())

// --- the timeline, in step with ?page= -----------------------------------------------------------------------------
const queryPage = computed(() => (typeof route.query.page === 'string' && route.query.page ? route.query.page : null))
const timelineId = ref<string | null>(queryPage.value)
// Whether this list added the ?page= entry itself: then closing goes back, so Back doesn't reopen it.
let pushed = false
watch(queryPage, (id) => {
  if (id) timelineId.value = id
  else pushed = false
})
const timelineOpen = computed({
  get: () => !!queryPage.value,
  set: (open) => {
    if (open || !queryPage.value) return
    if (pushed) {
      pushed = false
      router.back()
    } else router.replace({ query: { ...route.query, page: undefined } })
  },
})
function show(p: PageDTO) {
  if (queryPage.value === p.id) return
  // From one open timeline to another: replace, so Back still closes it in one step.
  const replace = !!queryPage.value
  timelineId.value = p.id
  if (!replace) pushed = true
  ;(replace ? router.replace : router.push)({ query: { ...route.query, page: p.id } })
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
        :items="VIEWS"
        size="sm"
        class="w-56 max-sm:min-h-11"
        aria-label="Which pages"
      />
    </div>
    <!-- Loading, failed and empty are different things: "no pages" only after an answer that says so. -->
    <div v-if="loading" class="space-y-2" data-pages-state="loading" aria-busy="true">
      <USkeleton v-for="n in 3" :key="n" class="h-16 w-full rounded-lg" />
    </div>
    <UAlert
      v-else-if="failed"
      data-pages-state="failed"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Pages couldn’t be loaded"
      description="This doesn’t mean nothing is happening. Try again, or check your notifications."
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', class: 'max-sm:min-h-11', onClick: () => refresh() }]"
    />
    <UEmpty
      v-else-if="empty"
      data-pages-state="empty"
      icon="i-lucide-siren"
      :title="VIEWS.find((v) => v.value === filter)!.empty"
      description="Set what pages you, and connect Telegram or ntfy, under Account > Paging."
    />
    <UAlert
      v-if="stale"
      data-pages-state="stale"
      color="warning"
      variant="subtle"
      icon="i-lucide-refresh-cw-off"
      title="This list may be out of date"
      description="The last refresh failed, so these are the pages from before."
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', class: 'max-sm:min-h-11', onClick: () => refresh() }]"
    />
    <div
      v-for="p in pages"
      :key="p.id"
      class="flex flex-wrap items-center gap-3 rounded-lg border border-default p-3"
      data-page-row
    >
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
    <div v-if="more && !failed" class="flex justify-center">
      <UButton
        label="Load more"
        color="neutral"
        variant="outline"
        class="max-sm:min-h-11"
        :loading="loadingMore"
        @click="limit += PAGE"
      />
    </div>
    <PagingTimeline v-model:open="timelineOpen" :page-id="timelineId" />
  </div>
</template>
