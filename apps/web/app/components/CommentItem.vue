<script setup lang="ts">
export interface CommentNode extends CommentDTO {
  replies: CommentNode[]
}

/**
 * `endpoint` is the comments collection URL, e.g. /api/tickets/4/comments or /api/tasks/9/comments.
 * Tickets: `teamBadges` marks authors on the team (for viewers outside it); `allowInternal` lets staff reply with an
 * internal note. Internal notes are styled apart and replies under them stay internal.
 */
const props = defineProps<{
  comment: CommentNode
  endpoint: string
  people: PublicUser[]
  depth?: number
  readonly?: boolean
  teamBadges?: boolean
  allowInternal?: boolean
}>()
/**
 * `deleted`: the comment `id` was deleted; `kept` when it stays as a "removed" placeholder for its replies, and
 * `gone` lists every row the server deleted (the comment, and placeholders left without replies).
 */
const emit = defineEmits<{ posted: [comment: CommentDTO]; updated: [comment: CommentDTO]; deleted: [id: number, kept: boolean, gone: number[]] }>()

const { user } = useUserSession()
const toast = useToast()
const replying = ref(false)
const removed = computed(() => isRemoved(props.comment))
const mine = computed(() => !!user.value && props.comment.authorId === user.value.id)
const canDelete = computed(() => !removed.value && (user.value?.isAdmin || mine.value))
// Only the author edits, and only words written here (GitHub comments are edited on GitHub).
const canEdit = computed(() => !removed.value && !props.readonly && mine.value && !props.comment.external)

// @mentions of known people stand out (in bold) inside the markdown.
const body = computed(() => boldMentions(props.comment.body, props.people.map(mentionHandle)))

// --- delete (after confirming) ---
const confirmDelete = ref(false)
const deleting = ref(false)
async function remove() {
  deleting.value = true
  try {
    const result = await $fetch<{ kept: boolean; deleted: number[] }>(`${props.endpoint}/${props.comment.id}`, { method: 'DELETE' })
    confirmDelete.value = false
    emit('deleted', props.comment.id, result.kept, result.deleted)
  } catch (e) {
    toast.add({ color: 'error', title: errorMessage(e, 'Could not delete the comment') })
  } finally {
    deleting.value = false
  }
}

// --- edit in place ---
const editing = ref(false)
const draft = ref('')
const saving = ref(false)
const editor = useTemplateRef<{ textareaRef: HTMLTextAreaElement }>('editor')
function startEdit() {
  draft.value = props.comment.body
  editing.value = true
  nextTick(() => editor.value?.textareaRef?.focus())
}
async function saveEdit() {
  const text = draft.value.trim()
  if (text === props.comment.body) return (editing.value = false)
  if (!text && !props.comment.attachments.length) return toast.add({ color: 'error', title: 'A comment can’t be empty. Delete it instead.' })
  saving.value = true
  try {
    const updated = await $fetch<CommentDTO>(`${props.endpoint}/${props.comment.id}`, { method: 'PATCH', body: { body: text } })
    editing.value = false
    emit('updated', updated)
  } catch (e) {
    toast.add({ color: 'error', title: errorMessage(e, 'Could not save the comment') })
  } finally {
    saving.value = false
  }
}
function onEditKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    saveEdit()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation() // don't also close a slide-over around the task
    editing.value = false
  }
}

function onPosted(comment: CommentDTO) {
  replying.value = false
  emit('posted', comment)
}
</script>

<template>
  <div :id="`comment-${comment.id}`" class="scroll-mt-24">
    <div
      class="flex gap-3"
      :class="comment.internal ? 'rounded-r-lg border-l-2 border-amber-400 bg-amber-50/80 py-3 pr-3 pl-3 dark:border-amber-500/70 dark:bg-amber-950/25' : ''"
    >
      <UserAvatar :user="{ name: comment.authorName, avatarUrl: comment.authorAvatarUrl }" size="sm" class="mt-0.5 shrink-0" />
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-baseline gap-x-2">
          <span class="text-sm font-medium text-highlighted">{{ comment.authorName }}</span>
          <span v-if="teamBadges && comment.authorIsInternal" class="self-center rounded-[4px] bg-elevated px-1.5 text-[11px] leading-5 font-medium text-muted">Team</span>
          <ULink v-if="comment.external" :to="comment.external.url ?? undefined" target="_blank" class="self-center" :aria-label="`${comment.authorName}'s comment on GitHub`">
            <UBadge label="via GitHub" size="sm" variant="soft" color="neutral" icon="i-lucide-github" />
          </ULink>
          <span v-if="comment.internal" class="flex items-center gap-1 self-center rounded-[4px] bg-amber-100 px-1.5 text-[11px] leading-5 font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
            <UIcon name="i-lucide-lock" class="size-3" />
            Internal
          </span>
          <!-- Posted from the other end of a ticket ↔ task link; the server only sends this to the team. -->
          <ULink
            v-if="comment.origin"
            :to="comment.origin.link"
            class="flex items-center gap-1 self-center text-xs text-muted hover:text-highlighted hover:underline"
            :aria-label="comment.origin.type === 'task' ? `Posted from task ${comment.origin.ref}` : `Posted from ticket ${comment.origin.ref}`"
          >
            <UIcon :name="comment.origin.type === 'task' ? 'i-lucide-square-kanban' : 'i-lucide-life-buoy'" class="size-3" />
            from {{ comment.origin.type }} {{ comment.origin.ref }}
          </ULink>
          <NuxtTime v-if="comment.createdAt" :datetime="comment.createdAt" relative :title="formatDateTime(comment.createdAt)" class="text-xs text-muted" />
          <UTooltip v-if="comment.editedAt && !removed" :text="`Edited ${formatDateTime(comment.editedAt)}`">
            <span class="text-xs text-dimmed">(edited)</span>
          </UTooltip>
        </div>
        <div v-if="editing" class="mt-1 space-y-2">
          <UTextarea
            ref="editor"
            v-model="draft"
            :rows="2"
            autoresize
            :maxrows="14"
            class="w-full"
            aria-label="Edit comment"
            :disabled="saving"
            @keydown="onEditKeydown"
          />
          <div class="flex items-center justify-end gap-2">
            <span class="mr-auto text-xs text-dimmed">Ctrl+Enter to save, Esc to cancel</span>
            <UButton size="xs" color="neutral" variant="ghost" label="Cancel" @click="editing = false" />
            <UButton size="xs" label="Save" :loading="saving" @click="saveEdit" />
          </div>
        </div>
        <template v-else>
          <MDC v-if="comment.body" :value="body" :parser-options="userMarkdown" class="[&>*:first-child]:mt-0 [&>*:last-child]:mb-0 mt-1 text-sm text-default" />
          <p v-else-if="removed" class="mt-1 text-sm text-dimmed italic">{{ comment.parentId ? 'This reply was removed.' : 'This comment was removed.' }}</p>
        </template>
        <AttachmentGrid v-if="comment.attachments.length" :attachments="comment.attachments" compact class="mt-2" />
        <div v-if="!editing" class="mt-1 flex gap-1">
          <UButton v-if="!readonly && !removed && (!comment.internal || allowInternal) && (depth ?? 0) < 4" size="xs" variant="link" color="neutral" icon="i-lucide-reply" label="Reply" class="px-0" @click="replying = !replying" />
          <UButton v-if="canEdit" size="xs" variant="link" color="neutral" icon="i-lucide-pencil" label="Edit" class="px-2" @click="startEdit" />
          <UButton v-if="canDelete" size="xs" variant="link" color="neutral" icon="i-lucide-trash-2" label="Delete" class="px-2" @click="confirmDelete = true" />
        </div>

        <UModal
          v-model:open="confirmDelete"
          title="Delete this comment?"
          :description="comment.replies.length ? 'Its text and files are removed for good. The replies stay, under a note that the comment was removed.' : 'Its text and files are removed for good.'"
        >
          <template #footer>
            <div class="flex w-full justify-end gap-2">
              <UButton color="neutral" variant="ghost" label="Keep it" @click="confirmDelete = false" />
              <UButton color="error" icon="i-lucide-trash-2" label="Delete comment" :loading="deleting" @click="remove" />
            </div>
          </template>
        </UModal>

        <CommentComposer
          v-if="replying"
          class="mt-2"
          :endpoint="endpoint"
          :people="people"
          :parent-id="comment.id"
          :force-internal="comment.internal"
          :placeholder="`Reply to ${comment.authorName}…`"
          autofocus
          @posted="onPosted"
          @cancel="replying = false"
        />

        <div v-if="comment.replies.length" class="mt-4 space-y-4 border-l-2 border-default pl-4">
          <CommentItem
            v-for="reply in comment.replies"
            :key="reply.id"
            :comment="reply"
            :endpoint="endpoint"
            :readonly="readonly"
            :team-badges="teamBadges"
            :allow-internal="allowInternal"
            :people="people"
            :depth="(depth ?? 0) + 1"
            @posted="(c) => emit('posted', c)"
            @updated="(c) => emit('updated', c)"
            @deleted="(id, kept, gone) => emit('deleted', id, kept, gone)"
          />
        </div>
      </div>
    </div>
  </div>
</template>
