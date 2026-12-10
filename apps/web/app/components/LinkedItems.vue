<script setup lang="ts">
/** Links to things elsewhere (pull requests, error reports, issues in other trackers) on a ticket or task. Team only. */
const props = defineProps<{ subject: 'ticket' | 'task'; id: number; editable?: boolean }>()

interface LinkView {
  id: number
  url: string
  title: string
  subtitle: string | null
  status: string | null
  iconUrl: string | null
  app: { id: string; name: string | null } | null
}

const toast = useToast()
const base = computed(() => `/api/${props.subject === 'ticket' ? 'tickets' : 'tasks'}/${props.id}/links`)
const { data: links, refresh } = useFetch<LinkView[]>(base, { lazy: true, default: () => [] })

const adding = ref(false)
const draft = ref({ url: '', title: '' })
async function add() {
  try {
    await $fetch(base.value, { method: 'POST', body: { url: draft.value.url.trim(), title: draft.value.title.trim() || draft.value.url.trim() } })
    draft.value = { url: '', title: '' }
    adding.value = false
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not add the link'), color: 'error' })
  }
}
async function remove(link: LinkView) {
  try {
    await $fetch(`/api/links/${link.id}`, { method: 'DELETE' })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
</script>

<template>
  <div v-if="links.length || editable" class="space-y-2">
    <div class="flex items-center justify-between">
      <p class="text-sm font-medium text-highlighted">Links</p>
      <UButton v-if="editable && !adding" size="xs" color="neutral" variant="ghost" icon="i-lucide-plus" label="Add" @click="adding = true" />
    </div>
    <ul v-if="links.length" class="space-y-1">
      <li v-for="link in links" :key="link.id" class="group flex items-start gap-2 rounded-md px-1.5 py-1 hover:bg-elevated/50">
        <img v-if="link.iconUrl" :src="link.iconUrl" alt="" class="mt-0.5 size-4 shrink-0 rounded-sm" referrerpolicy="no-referrer" />
        <UIcon v-else name="i-lucide-link" class="mt-0.5 size-4 shrink-0 text-muted" />
        <a :href="link.url" target="_blank" rel="noopener noreferrer nofollow" class="min-w-0 flex-1">
          <span class="flex items-center gap-2">
            <span class="truncate text-sm text-default">{{ link.title }}</span>
            <UBadge v-if="link.status" :label="link.status" color="neutral" variant="subtle" size="sm" />
          </span>
          <span v-if="link.subtitle || link.app" class="block truncate text-xs text-muted">{{ [link.subtitle, link.app?.name && `via ${link.app.name}`].filter(Boolean).join(' · ') }}</span>
        </a>
        <UButton v-if="editable" size="xs" color="neutral" variant="ghost" icon="i-lucide-x" class="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" :aria-label="`Remove link ${link.title}`" @click="remove(link)" />
      </li>
    </ul>
    <p v-else-if="!adding" class="text-sm text-muted">No links.</p>
    <form v-if="adding" class="space-y-2" @submit.prevent="add">
      <UInput v-model="draft.url" type="url" placeholder="https://…" size="sm" class="w-full" aria-label="Link address" autofocus />
      <UInput v-model="draft.title" placeholder="Title (optional)" size="sm" class="w-full" aria-label="Link title" />
      <div class="flex justify-end gap-2">
        <UButton size="xs" color="neutral" variant="ghost" label="Cancel" @click="adding = false" />
        <UButton type="submit" size="xs" label="Add link" :disabled="!draft.url.trim()" />
      </div>
    </form>
  </div>
</template>
