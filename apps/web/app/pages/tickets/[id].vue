<script setup lang="ts">
import type { CommentNode } from '~/components/CommentItem.vue'

definePageMeta({ middleware: 'auth' })

const route = useRoute()
const id = computed(() => Number(route.params.id))
const { user, internal, staff, admin, registered } = useAccess()
const toast = useToast()
const sitePaths = useSitePaths()

// deep: realtime handlers patch comments and status in place.
const { data: ticket, error, refresh } = await useFetch<TicketDetailDTO>(() => `/api/tickets/${id.value}`, { deep: true })
if (error.value) {
  throw createError({ status: error.value.statusCode ?? 404, message: errorMessage(error.value, 'Ticket not found'), fatal: true })
}
const pagingBanner = ref<{ pageTheTeam: () => void } | null>(null)
const { data: people } = await useFetch<PublicUser[]>(() => `/api/tickets/${id.value}/mentionable`, { default: () => [] })

useSeoMeta({ title: () => (ticket.value ? `${ticket.value.title} · #${shortRef(ticket.value.reference)}` : 'Ticket') })

const isReporter = computed(() => !!ticket.value?.creatorId && ticket.value.creatorId === user.value?.id)
const isPublic = computed(() => ticket.value?.visibility === 'public')
/** Mirrors the server: staff anywhere, the reporter on their own ticket, registered outside people on public tickets. */
const canReply = computed(() => staff.value || isReporter.value || (isPublic.value && registered.value && !internal.value))
const canFollow = computed(() => registered.value || isReporter.value)
const publicLink = computed(() => (ticket.value ? sitePaths.url(`/issues/${ticket.value.reference}`) : ''))

const thread = computed<CommentNode[]>(() => commentTree(ticket.value?.comments ?? []))
const publicCount = computed(() => ticket.value?.comments.filter((c) => !c.internal).length ?? 0)
const noteCount = computed(() => (ticket.value?.comments.length ?? 0) - publicCount.value)
/** Staff comments can also go to the conversation the ticket came from and to its tasks. */
const mirror = computed(() =>
  staff.value && ticket.value && (ticket.value.conversationId || ticket.value.tasks.length)
    ? { conversation: ticket.value.conversationId ? (ticket.value.creatorName ?? 'the customer') : null, tasks: ticket.value.tasks.map((t) => t.ref) }
    : undefined,
)

function addComment(comment: CommentDTO) {
  if (!ticket.value || comment.ticketId !== ticket.value.id) return
  if (!ticket.value.comments.some((c) => c.id === comment.id)) ticket.value.comments.push(comment)
  // Replying follows the ticket.
  if (comment.authorId === user.value?.id && !ticket.value.watching) {
    ticket.value.watching = true
    ticket.value.watcherCount++
  }
}
/** A comment with replies stays as a "removed" placeholder (`kept`); `gone` are rows the server deleted. */
function removeComment(commentId: number, kept: boolean, gone: number[] = []) {
  if (!ticket.value) return
  let list = withoutComment(ticket.value.comments, commentId, kept)
  for (const other of gone) if (other !== commentId) list = withoutComment(list, other, false)
  ticket.value.comments = list
}
function updateComment(comment: CommentDTO) {
  if (!ticket.value || comment.ticketId !== ticket.value.id) return
  // Outside people get no user ids, so keep the one we know (their own comments).
  ticket.value.comments = withComment(ticket.value.comments, { ...comment, authorId: comment.authorId ?? ticket.value.comments.find((c) => c.id === comment.id)?.authorId ?? null })
}

/** Keeps names we already know when an update arrives without them (outside people get no user ids). */
function applyTicket(t: TicketDTO) {
  if (!ticket.value || t.id !== ticket.value.id) return
  Object.assign(ticket.value, {
    ...t,
    creatorId: t.creatorId ?? ticket.value.creatorId,
    creatorName: t.creatorName ?? ticket.value.creatorName,
  })
}

onRealtime('comment.created', addComment)
onRealtime('comment.updated', updateComment)
onRealtime('comment.deleted', ({ id: commentId, ticketId, kept }) => ticketId === id.value && removeComment(commentId, kept))
onRealtime('ticket.updated', applyTicket)
onRealtime('ticket.deleted', async ({ id: deleted }) => {
  if (deleted !== id.value) return
  toast.add({ title: 'This ticket was deleted', color: 'warning' })
  await navigateTo('/tickets')
})
onRealtimeResync(() => refresh())

// Jump to a comment linked from a notification once it has rendered.
onMounted(() => {
  if (route.hash) nextTick(() => document.querySelector(route.hash)?.scrollIntoView({ behavior: 'smooth' }))
})

async function patch(body: Record<string, unknown>, success: (t: TicketDTO) => string) {
  const updated = await $fetch<TicketDTO>(`/api/tickets/${id.value}`, { method: 'PATCH', body })
  applyTicket(updated)
  toast.add({ title: success(updated), color: 'success', icon: 'i-lucide-circle-check' })
  return updated
}

// --- Title (staff edit inline) ---
const editingTitle = ref(false)
const titleDraft = ref('')
const savingTitle = ref(false)
function editTitle() {
  titleDraft.value = ticket.value?.title ?? ''
  editingTitle.value = true
}
async function saveTitle() {
  const title = titleDraft.value.trim()
  if (!title || title === ticket.value?.title) return (editingTitle.value = false)
  savingTitle.value = true
  try {
    await patch({ title }, () => 'Title updated')
    editingTitle.value = false
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    savingTitle.value = false
  }
}

// --- Assignment (any staff person) ---
const { data: staffPeople } = await useFetch<PublicUser[]>('/api/members', { key: 'members-assignable', getCachedData: keepAcrossPages, query: { agents: 'assignable' }, default: () => [], immediate: staff.value })
const staffItems = computed(() => [
  { label: 'Unassigned', value: null, icon: 'i-lucide-user-x' },
  ...staffPeople.value
    .filter((p) => !p.suspended || p.id === ticket.value?.assigneeId)
    .map((p) => ({ label: p.id === user.value?.id ? `${p.name} (you)` : p.suspended ? `${p.name} (suspended)` : p.name, value: p.id, avatar: p.agent ? { icon: 'i-lucide-bot' } : avatarFor(p) })),
])
const assigning = ref(false)
async function assign(assigneeId: string | null) {
  if (!ticket.value || assigneeId === ticket.value.assigneeId) return
  assigning.value = true
  try {
    await patch({ assigneeId }, (t) => (assigneeId ? `Assigned to ${t.assigneeName}` : 'Unassigned'))
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    assigning.value = false
  }
}

// --- Labels (the team sees them; staff change them) ---
const { data: labels } = await useFetch<LabelDTO[]>('/api/labels', { key: 'labels', getCachedData: keepAcrossPages, default: () => [], immediate: internal.value })
onRealtime('labels.updated', (all) => (labels.value = all))
const labelling = ref(false)
async function setLabels(labelIds: number[]) {
  labelling.value = true
  try {
    applyTicket(await $fetch<TicketDTO>(`/api/tickets/${id.value}`, { method: 'PATCH', body: { labelIds } }))
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    labelling.value = false
  }
}

const updating = ref<TicketStatus | null>(null)
async function setStatus(status: TicketStatus) {
  updating.value = status
  try {
    await patch({ status }, () => `Marked ${status.toLowerCase()}`)
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    updating.value = null
  }
}

// --- Visibility ---
const confirmPublish = ref(false)
const changingVisibility = ref(false)
async function setVisibility(visibility: TicketVisibility) {
  changingVisibility.value = true
  try {
    await patch({ visibility }, () => (visibility === 'public' ? 'Published: anyone with the link can see it' : 'Made private'))
    confirmPublish.value = false
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    changingVisibility.value = false
  }
}
async function copyPublicLink() {
  await navigator.clipboard.writeText(publicLink.value)
  toast.add({ title: 'Public link copied', icon: 'i-lucide-copy-check' })
}

// --- Following ---
const following = ref(false)
async function toggleFollow() {
  if (!ticket.value) return
  following.value = true
  try {
    const state = await $fetch<{ watching: boolean; watcherCount: number }>(`/api/tickets/${id.value}/watch`, {
      method: ticket.value.watching ? 'DELETE' : 'POST',
    })
    Object.assign(ticket.value, state)
    toast.add({ title: state.watching ? 'Following: you will be notified of updates' : 'Unfollowed', icon: state.watching ? 'i-lucide-bell-ring' : 'i-lucide-bell-off' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    following.value = false
  }
}

const confirmDelete = ref(false)
async function deleteTicket() {
  try {
    await $fetch(`/api/tickets/${id.value}`, { method: 'DELETE' })
    toast.add({ title: 'Ticket deleted', color: 'success' })
    await navigateTo('/tickets')
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}

// Support -> project hand-off
const { active: projects, refresh: refreshProjects } = useProjects()
if (staff.value) await refreshProjects()
const handingOff = ref(false)
const handOffItems = computed(() => projects.value.map((p) => ({ label: p.name, suffix: p.key, onSelect: () => handOff(p) })))
// Asks first when there is a thread to copy, or when the ticket already has a task (so the same work doesn't land on a
// board twice by accident).
const confirmHandOff = ref<{ key: string; name: string } | null>(null)
function handOff(project: { key: string; name: string }) {
  if (ticket.value?.tasks.length || ticket.value?.comments.length) confirmHandOff.value = project
  else createTask(project.key)
}
async function confirmedHandOff(options: { copyComments: boolean; includeNotes: boolean }) {
  if (!confirmHandOff.value) return
  await createTask(confirmHandOff.value.key, options)
  confirmHandOff.value = null
}
async function createTask(projectKey: string, options: { copyComments: boolean; includeNotes: boolean } = { copyComments: false, includeNotes: false }) {
  handingOff.value = true
  try {
    const task = await $fetch<TaskDTO & { projectKey: string }>(`/api/tickets/${id.value}/task`, { method: 'POST', body: { projectKey, ...options } })
    await refresh()
    toast.add({
      title: `Created ${task.ref}`,
      icon: 'i-lucide-circle-check',
      color: 'success',
      actions: [{ label: 'Open', to: `/projects/${projectKey}/${task.number}`, variant: 'outline' }],
    })
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not create the task'), color: 'error' })
  } finally {
    handingOff.value = false
  }
}

async function copyReference() {
  await navigator.clipboard.writeText(ticket.value!.reference)
  toast.add({ title: 'Reference copied', icon: 'i-lucide-copy-check' })
}
</script>

<template>
  <UDashboardPanel id="ticket">
    <template #header>
      <AppNavbar :title="ticket ? `Ticket #${shortRef(ticket.reference)}` : 'Ticket'">
        <template #right>
          <UButton to="/tickets" color="neutral" variant="ghost" icon="i-lucide-arrow-left" label="Back" class="hidden sm:inline-flex" />
        </template>
      </AppNavbar>
    </template>

    <template #body>
      <div v-if="ticket" class="mx-auto grid w-full max-w-6xl gap-8 lg:grid-cols-[1fr_18rem]">
        <div class="min-w-0 space-y-8">
          <section class="space-y-4">
            <div class="flex flex-wrap items-center gap-2">
              <TicketStatusBadge :status="ticket.status" />
              <TicketUrgencyBadge v-if="ticket.urgency !== 'Default'" :urgency="ticket.urgency" />
              <UBadge v-if="isPublic" color="info" variant="soft" icon="i-lucide-globe" label="Public" />
              <UBadge v-else-if="internal" color="neutral" variant="soft" icon="i-lucide-lock" label="Private" />
            </div>

            <form v-if="editingTitle" class="flex items-center gap-2" @submit.prevent="saveTitle">
              <UInput
                v-model="titleDraft"
                :maxlength="140"
                autofocus
                size="lg"
                class="flex-1"
                aria-label="Ticket title"
                @keydown.esc="editingTitle = false"
              />
              <UButton type="submit" icon="i-lucide-check" aria-label="Save title" :loading="savingTitle" />
              <UButton color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Cancel editing" @click="editingTitle = false" />
            </form>
            <div v-else class="group flex items-start gap-2">
              <h1 class="min-w-0 text-[22px] leading-tight font-semibold tracking-[-0.02em] break-words text-highlighted">{{ ticket.title }}</h1>
              <UButton
                v-if="staff"
                icon="i-lucide-pencil"
                size="xs"
                color="neutral"
                variant="ghost"
                aria-label="Edit title"
                class="mt-0.5 opacity-60 group-hover:opacity-100"
                @click="editTitle"
              />
            </div>

            <MDC :value="ticket.info" :parser-options="userMarkdown" class="[&>*:first-child]:mt-0 [&>*:last-child]:mb-0 text-base leading-relaxed text-default" />
            <AttachmentGrid :attachments="ticket.attachments" />
          </section>

          <PagingBanner
            v-if="internal"
            ref="pagingBanner"
            :key="`page-${ticket.id}`"
            subject-type="ticket"
            :subject-id="ticket.id"
            :label="`#${ticket.id} ${ticket.title}`"
            :urgent="ticket.urgency !== 'Default'"
          />

          <TicketDuplicates :key="`dup-${ticket.id}`" :ticket-id="ticket.id" />

          <UAlert
            v-if="ticket.conversationId"
            color="neutral"
            variant="subtle"
            icon="i-lucide-messages-square"
            title="Opened from a support conversation"
            :actions="[{ label: 'Open conversation', to: `/conversations?c=${ticket.conversationId}`, color: 'neutral', variant: 'outline', trailingIcon: 'i-lucide-arrow-right' }]"
          />

          <section class="space-y-6">
            <h2 class="flex flex-wrap items-center gap-2 text-sm font-semibold text-highlighted">
              <UIcon name="i-lucide-messages-square" class="size-4" />
              Activity
              <UBadge :label="String(publicCount)" color="neutral" variant="subtle" size="sm" />
              <UBadge v-if="noteCount" :label="`${noteCount} internal`" color="warning" variant="soft" size="sm" icon="i-lucide-lock" />
            </h2>

            <p v-if="!thread.length" class="text-sm text-muted">
              {{ canReply ? 'No comments yet. Add context, ask a question, or attach a document.' : 'No comments yet.' }}
            </p>
            <div v-else class="space-y-6">
              <CommentItem
                v-for="comment in thread"
                :key="comment.id"
                :comment="comment"
                :endpoint="`/api/tickets/${ticket.id}/comments`"
                :people="people"
                :readonly="!canReply"
                :team-badges="!internal"
                :allow-internal="staff"
                @posted="addComment"
                @updated="updateComment"
                @deleted="removeComment"
              />
            </div>

            <CommentComposer
              v-if="canReply"
              :endpoint="`/api/tickets/${ticket.id}/comments`"
              :people="people"
              :ai-ticket-id="ticket.id"
              :mirror="mirror"
              :allow-internal="staff"
              :audience="isPublic ? 'everyone — this issue is public' : 'the person who reported it and anyone following'"
              :submit-label="staff ? 'Reply' : 'Comment'"
              :placeholder="staff && isPublic ? 'Reply publicly… anyone with the link can read this' : undefined"
              @posted="addComment"
            />
            <UAlert
              v-else
              color="neutral"
              variant="subtle"
              icon="i-lucide-eye"
              :title="internal ? 'You have read-only access' : 'Replies are closed for you on this ticket'"
              :description="internal ? 'Viewers can follow tickets but not reply or change them.' : undefined"
            />

            <TicketDuplicates :key="`dup-note-${ticket.id}`" :ticket-id="ticket.id" footnote />
          </section>
        </div>

        <aside class="space-y-4 lg:sticky lg:top-0 lg:self-start">
          <!-- One properties panel: sections divided by rules instead of separate cards -->
          <div class="divide-y divide-default overflow-hidden rounded-[10px] border border-default bg-default">
            <section class="p-5">
              <div class="flex items-center justify-between gap-2">
                <UButton
                  v-if="canFollow"
                  :icon="ticket.watching ? 'i-lucide-bell-off' : 'i-lucide-bell'"
                  :label="ticket.watching ? 'Unfollow' : 'Follow'"
                  :color="ticket.watching ? 'neutral' : 'primary'"
                  :variant="ticket.watching ? 'outline' : 'soft'"
                  size="sm"
                  :loading="following"
                  @click="toggleFollow"
                />
                <span class="flex items-center gap-1 text-sm text-muted">
                  <UIcon name="i-lucide-users" class="size-4" />
                  {{ ticket.watcherCount }} follower{{ ticket.watcherCount === 1 ? '' : 's' }}
                </span>
              </div>
            </section>
            <section class="p-5">
              <dl class="space-y-4 text-sm">
                <div>
                  <dt class="text-muted">Reference</dt>
                  <dd class="mt-0.5 flex items-center gap-1 font-mono text-xs text-highlighted">
                    <span class="truncate">{{ ticket.reference }}</span>
                    <UButton icon="i-lucide-copy" size="xs" color="neutral" variant="ghost" aria-label="Copy reference" @click="copyReference" />
                  </dd>
                </div>
                <div>
                  <dt class="text-muted">Opened by</dt>
                  <dd class="mt-0.5 flex items-center gap-2 text-highlighted">
                    <UAvatar :text="initials(ticket.creatorName ?? '?')" size="2xs" />
                    {{ isReporter ? `${ticket.creatorName ?? 'You'} (you)` : (ticket.creatorName ?? 'Unknown') }}
                  </dd>
                </div>
                <div>
                  <dt class="flex items-center justify-between text-muted">
                    Assignee
                    <UButton
                      v-if="staff && ticket.assigneeId !== user?.id"
                      size="xs"
                      variant="link"
                      color="primary"
                      label="Assign to me"
                      class="p-0"
                      :loading="assigning"
                      @click="assign(user!.id)"
                    />
                  </dt>
                  <dd class="mt-1">
                    <USelectMenu
                      v-if="staff"
                      :model-value="ticket.assigneeId"
                      :items="staffItems"
                      value-key="value"
                      :search-input="{ placeholder: 'Find a teammate…' }"
                      :loading="assigning"
                      class="w-full"
                      aria-label="Assign ticket"
                      @update:model-value="(v: string | null) => assign(v)"
                    />
                    <span v-else class="flex items-center gap-2 text-highlighted">
                      <UserAvatar v-if="ticket.assigneeName" :user="{ name: ticket.assigneeName, avatarUrl: staffPeople.find((p) => p.id === ticket!.assigneeId)?.avatarUrl }" size="2xs" />
                      {{ ticket.assigneeName ?? 'Not picked up yet' }}
                    </span>
                  </dd>
                </div>
                <div v-if="internal">
                  <dt class="text-muted">Labels</dt>
                  <dd class="mt-1">
                    <LabelPicker
                      :model-value="ticket.labelIds"
                      :labels="labels"
                      :readonly="!staff"
                      :loading="labelling"
                      @update:model-value="setLabels"
                      @created="(l) => (labels = [...labels, l])"
                    />
                  </dd>
                </div>
                <div>
                  <dt class="text-muted">Opened</dt>
                  <dd class="mt-0.5 text-highlighted">{{ formatDateTime(ticket.createdAt) }}</dd>
                </div>
                <div v-if="ticket.publishedAt && isPublic">
                  <dt class="text-muted">Published</dt>
                  <dd class="mt-0.5 text-highlighted">{{ formatDateTime(ticket.publishedAt) }}</dd>
                </div>
                <div v-if="ticket.resolvedAt">
                  <dt class="text-muted">{{ ticket.status === 'Closed' ? 'Closed' : 'Resolved' }}</dt>
                  <dd class="mt-0.5 text-highlighted">{{ formatDateTime(ticket.resolvedAt) }}</dd>
                </div>
              </dl>
            </section>
            <section v-if="staff || isPublic" class="p-5">
              <p class="mb-1 flex items-center gap-2 text-sm font-medium text-highlighted">
                <UIcon :name="isPublic ? 'i-lucide-globe' : 'i-lucide-lock'" class="size-4" :class="isPublic ? 'text-info' : 'text-muted'" />
                {{ isPublic ? 'Public' : 'Private' }}
              </p>
              <p class="mb-3 text-xs text-muted">
                {{ isPublic ? 'Listed on the public issues page. Anyone with the link can read it; internal notes stay hidden.' : 'Only the reporter and the team can see this ticket.' }}
              </p>
              <div class="flex flex-col gap-2">
                <UButton v-if="isPublic" icon="i-lucide-link" label="Copy public link" color="neutral" variant="outline" size="sm" block @click="copyPublicLink" />
                <UButton v-if="isPublic" :to="`/issues/${ticket.reference}`" icon="i-lucide-external-link" label="View public page" color="neutral" variant="ghost" size="sm" block />
                <template v-if="staff">
                  <UButton
                    v-if="!isPublic"
                    icon="i-lucide-globe"
                    label="Make public"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    block
                    @click="confirmPublish = true"
                  />
                  <UButton
                    v-else
                    icon="i-lucide-lock"
                    label="Make private"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    block
                    :loading="changingVisibility"
                    @click="setVisibility('private')"
                  />
                </template>
              </div>
            </section>
            <section v-if="internal" class="p-5">
              <LinkedItems subject="ticket" :id="ticket.id" :editable="staff" />
            </section>
            <section v-if="internal && (ticket.tasks.length || (staff && projects.length))" class="p-5">
              <p class="mb-3 text-sm font-medium text-highlighted">Tasks</p>
              <ul v-if="ticket.tasks.length" class="mb-3 space-y-1.5">
                <li v-for="t in ticket.tasks" :key="t.id">
                  <NuxtLink :to="`/projects/${t.projectKey}/${t.number}`" class="flex items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-elevated">
                    <UIcon :name="t.isDone ? 'i-lucide-circle-check' : 'i-lucide-circle-dashed'" class="size-4 shrink-0" :class="t.isDone ? 'text-success' : 'text-muted'" />
                    <span class="font-mono text-xs text-muted">{{ t.ref }}</span>
                    <span class="min-w-0 flex-1 truncate">{{ t.title }}</span>
                  </NuxtLink>
                  <p class="ml-7 text-xs text-dimmed">{{ t.status }}</p>
                </li>
              </ul>
              <UDropdownMenu v-if="staff && projects.length" :items="handOffItems" :content="{ align: 'start' }">
                <UButton
                  :icon="ticket.tasks.length ? 'i-lucide-folder-check' : 'i-lucide-folder-input'"
                  :label="ticket.tasks.length ? 'Create another task in…' : 'Create task in…'"
                  :color="ticket.tasks.length ? 'success' : 'neutral'"
                  :variant="ticket.tasks.length ? 'soft' : 'outline'"
                  size="sm"
                  block
                  :loading="handingOff"
                />
              </UDropdownMenu>
            </section>
            <section v-if="staff" class="p-5">
              <p class="mb-1 text-sm font-medium text-highlighted">Paging</p>
              <p class="mb-3 text-xs text-muted">Reach the team on their phones and chat apps, now.</p>
              <UButton icon="i-lucide-siren" label="Page the team" color="neutral" variant="outline" size="sm" block @click="pagingBanner?.pageTheTeam()" />
            </section>
            <section v-if="staff" class="p-5">
              <p class="mb-3 text-sm font-medium text-highlighted">Status</p>
              <div class="grid grid-cols-2 gap-2">
                <UButton
                  v-for="status in TICKET_STATUSES"
                  :key="status"
                  :icon="statusMeta[status].icon"
                  :label="statusMeta[status].label"
                  :color="ticket.status === status ? statusMeta[status].color : 'neutral'"
                  :variant="ticket.status === status ? 'soft' : 'outline'"
                  :loading="updating === status"
                  :disabled="ticket.status === status"
                  size="sm"
                  block
                  @click="setStatus(status)"
                />
              </div>
              <template v-if="admin">
                <USeparator class="my-4" />
                <UButton color="error" variant="ghost" icon="i-lucide-trash-2" label="Delete ticket" block size="sm" @click="confirmDelete = true" />
              </template>
            </section>

          </div>

          <AiTicketPanel v-if="internal" :key="`ai-${ticket.id}`" :ticket="ticket" :labels="labels" :can-edit="staff" @updated="applyTicket" />

          <AppsAgentSessions v-if="internal" :key="`agents-${ticket.id}`" subject="ticket" :id="ticket.id" :can-stop="staff" />

          <AppsExtensions v-if="internal" subject="ticket" :id="ticket.id" :can-act="staff" @refresh="refresh()" />
        </aside>
      </div>

      <UModal v-model:open="confirmPublish" title="Make this ticket public?">
        <template #body>
          <div class="space-y-3 text-sm">
            <p>Anyone with the link, including people without an account, will be able to read:</p>
            <ul class="list-inside list-disc space-y-1 text-muted">
              <li>the title, description and attached files</li>
              <li>every reply that is not an internal note, with the authors' names</li>
              <li>the reporter's name, status, urgency and the assignee's name</li>
            </ul>
            <p class="flex items-start gap-2 rounded-md bg-amber-50 p-2 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <UIcon name="i-lucide-lock" class="mt-0.5 size-4 shrink-0" />
              Internal notes stay visible to the team only.
            </p>
            <p class="text-muted">It will also be listed on the public issues page, and signed-in people can follow it and reply.</p>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" label="Keep private" @click="confirmPublish = false" />
            <UButton icon="i-lucide-globe" label="Make public" :loading="changingVisibility" @click="setVisibility('public')" />
          </div>
        </template>
      </UModal>

      <TicketHandOffConfirm
        v-if="confirmHandOff"
        :open="!!confirmHandOff"
        :existing="ticket?.tasks.map((t) => t.ref) ?? []"
        :project-name="confirmHandOff.name"
        :reply-count="publicCount"
        :note-count="noteCount"
        :loading="handingOff"
        @update:open="(v) => !v && (confirmHandOff = null)"
        @confirm="confirmedHandOff"
      />

      <UModal v-model:open="confirmDelete" title="Delete this ticket?" description="The ticket, its comments and every attached file are removed for good.">
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" label="Keep it" @click="confirmDelete = false" />
            <UButton color="error" icon="i-lucide-trash-2" label="Delete" @click="deleteTicket" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
