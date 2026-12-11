<script setup lang="ts">
/**
 * Comment box with @mentions and file attachments, shared by tickets and tasks (`endpoint` is the comments URL). Typing `@` opens a picker of people who can see the ticket;
 * Enter/Tab picks the highlighted person, Ctrl/Cmd+Enter posts.
 *
 * Tickets: `allowInternal` adds a Reply / Internal note switch for staff. It starts on Reply and remembers the last choice
 * (between posts and across tickets); `forceInternal` is for replies inside an internal thread. While writing an internal
 * note only people on the team can be mentioned. Internal notes are amber here and in the thread, replies are plain in
 * both; a staff reply names who will see it (`audience`).
 *
 * `mirror` lists where a ticket comment can also go (its support conversation, its tasks); the boxes start ticked and
 * remember the last choice.
 *
 * Tasks: `ticket` offers posting the comment on the task's ticket too, as an internal note (always the starting choice)
 * or as a reply, and a reply on to the ticket's conversation. Both boxes start ticked and remember the last choice. An
 * internal task comment (`ticket.internalOnly`) can only go as a note.
 */
const props = defineProps<{
  endpoint: string
  people: PublicUser[]
  parentId?: number
  placeholder?: string
  autofocus?: boolean
  allowInternal?: boolean
  forceInternal?: boolean
  /** Label of the submit button when posting a public comment (default "Comment" / "Reply"). */
  submitLabel?: string
  /** Who sees a staff reply, for the warning, e.g. "the person who reported it". */
  audience?: string
  /** A ticket: offers AI writing help (draft, improve…) when an admin has turned it on. */
  aiTicketId?: number
  /** A ticket's other places: its support conversation (customer's name) and its tasks (references, e.g. WEB-12). */
  mirror?: { conversation: string | null; tasks: string[] }
  /** A task's ticket (its reference) and the customer's name in that ticket's conversation, if there is one. */
  ticket?: { reference: string; conversation: string | null; internalOnly?: boolean }
}>()
const emit = defineEmits<{ posted: [comment: CommentDTO]; cancel: [] }>()

const toast = useToast()
const body = ref('')
const files = ref<File[]>([])
const mentioned = ref(new Map<string, PublicUser>())
const sending = ref(false)
const textarea = useTemplateRef<{ textareaRef: HTMLTextAreaElement }>('textarea')
const dragging = ref(false)
const chips = useTemplateRef<{ add: (list: FileList | null) => void }>('chips')
// Reply or Internal note: starts on Reply and stays on whatever was picked last.
const { mode, mirror: mirrorPrefs } = useCommentPrefs()
const canMirrorConversation = computed(() => !!props.mirror?.conversation && !props.parentId)
const canMirrorTasks = computed(() => !!props.mirror?.tasks.length && !props.parentId)
function setMirror(key: 'conversation' | 'tasks' | 'ticket' | 'ticketConversation', value: boolean | 'indeterminate') {
  mirrorPrefs.value = { ...mirrorPrefs.value, [key]: value === true }
}

// --- a task comment on its ticket ---
const canPostToTicket = computed(() => !!props.ticket && !props.parentId)
const toTicket = computed(() => canPostToTicket.value && mirrorPrefs.value.ticket !== false)
/** Not remembered: every comment starts as an internal note, so nothing reaches the customer by habit. */
const ticketAs = ref<'note' | 'reply'>('note')
const ticketRef = computed(() => (props.ticket ? `#${shortRef(props.ticket.reference)}` : ''))
const ticketAsItems = computed(() => [
  { label: 'as an internal note', value: 'note' },
  { label: 'as a reply', value: 'reply', disabled: !!props.ticket?.internalOnly },
])
watch(
  () => props.ticket?.internalOnly,
  (only) => {
    if (only) ticketAs.value = 'note'
  },
  { immediate: true },
)
const canTicketConversation = computed(() => toTicket.value && ticketAs.value === 'reply' && !!props.ticket?.conversation)

// --- AI writing help (staff, when on) ---
const { staff } = useAccess()
const { data: aiStatus } = useFetch<AiStatusDTO>('/api/ai/status', { key: 'ai-status', getCachedData: keepAcrossPages, default: () => ({ summaries: false, writing: false, triage: false }), immediate: !!props.aiTicketId && staff.value })
const aiOn = computed(() => !!props.aiTicketId && staff.value && aiStatus.value.writing)
const writing = ref(false)
async function aiWrite(writeMode: 'draft' | 'improve' | 'shorter' | 'friendlier' | 'formal' | 'fix') {
  writing.value = true
  try {
    const { text } = await $fetch<{ text: string }>('/api/ai/write', {
      method: 'POST',
      body: { mode: writeMode, ticketId: props.aiTicketId, text: writeMode === 'draft' ? undefined : body.value, internal: internal.value },
    })
    body.value = text
    nextTick(() => textarea.value?.textareaRef?.focus())
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    writing.value = false
  }
}
const aiItems = computed(() => [
  [{ label: internal.value ? 'Draft a note' : 'Draft a reply', icon: 'i-lucide-pen-line', onSelect: () => aiWrite('draft') }],
  [
    { label: 'Improve', icon: 'i-lucide-wand-sparkles', disabled: !body.value.trim(), onSelect: () => aiWrite('improve') },
    { label: 'Shorter', icon: 'i-lucide-minimize-2', disabled: !body.value.trim(), onSelect: () => aiWrite('shorter') },
    { label: 'Friendlier', icon: 'i-lucide-smile', disabled: !body.value.trim(), onSelect: () => aiWrite('friendlier') },
    { label: 'More formal', icon: 'i-lucide-briefcase', disabled: !body.value.trim(), onSelect: () => aiWrite('formal') },
    { label: 'Fix spelling', icon: 'i-lucide-spell-check', disabled: !body.value.trim(), onSelect: () => aiWrite('fix') },
  ],
])
const showSwitch = computed(() => !!props.allowInternal && !props.forceInternal && !props.parentId)
const internal = computed(() => !!props.forceInternal || (showSwitch.value && mode.value === 'internal'))
/** A staff message people outside the team will read. */
const outward = computed(() => !!props.allowInternal && !internal.value)
const modeItems = [
  { label: 'Reply', value: 'reply', icon: 'i-lucide-message-square' },
  { label: 'Internal note', value: 'internal', icon: 'i-lucide-lock' },
]

// --- mentions ---------------------------------------------------------------------------------------------------
/** Badge team members only when people outside the team are in the list too. */
const mixed = computed(() => props.people.some((p) => !p.isInternal))
const query = ref<string | null>(null)
const highlighted = ref(0)
const matches = computed(() => {
  if (query.value === null) return []
  const q = query.value.toLowerCase()
  return props.people
    .filter((p) => !p.suspended && (!internal.value || p.isInternal) && (p.name.toLowerCase().includes(q) || mentionHandle(p).toLowerCase().includes(q)))
    .slice(0, 6)
})

function updateQuery() {
  const el = textarea.value?.textareaRef
  if (!el) return
  const before = body.value.slice(0, el.selectionStart)
  const match = /(?:^|\s)@([\w]*)$/.exec(before)
  query.value = match ? match[1]! : null
  highlighted.value = 0
}

function pick(person: PublicUser) {
  const el = textarea.value?.textareaRef
  if (!el) return
  const caret = el.selectionStart
  const before = body.value.slice(0, caret).replace(/@[\w]*$/, `@${mentionHandle(person)} `)
  body.value = before + body.value.slice(caret)
  mentioned.value.set(person.id, person)
  query.value = null
  nextTick(() => {
    el.focus()
    el.setSelectionRange(before.length, before.length)
  })
}

function onKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    submit()
    return
  }
  if (!matches.value.length) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const n = matches.value.length
    highlighted.value = (highlighted.value + (event.key === 'ArrowDown' ? 1 : n - 1)) % n
  } else if (event.key === 'Enter' || event.key === 'Tab') {
    event.preventDefault()
    pick(matches.value[highlighted.value]!)
  } else if (event.key === 'Escape') {
    query.value = null
  }
}

// --- submit -----------------------------------------------------------------------------------------------------
async function submit() {
  if (sending.value || (!body.value.trim() && !files.value.length)) return
  sending.value = true
  // What was sent, so changes made while it is on its way (more typing, picking Reply) survive.
  const sent = { body: body.value, files: files.value }
  try {
    const form = new FormData()
    form.set('body', body.value.trim())
    if (props.parentId) form.set('parentId', String(props.parentId))
    if (internal.value) form.set('internal', 'true')
    if (canMirrorConversation.value && mirrorPrefs.value.conversation) form.set('toConversation', 'true')
    if (canMirrorTasks.value && mirrorPrefs.value.tasks) form.set('toTasks', 'true')
    if (toTicket.value) {
      form.set('toTicket', 'true')
      form.set('ticketAs', ticketAs.value)
      if (canTicketConversation.value && mirrorPrefs.value.ticketConversation !== false) form.set('toConversation', 'true')
    }
    // Only people whose @username is still in the text count as mentioned.
    for (const person of mentioned.value.values()) {
      if (internal.value && !person.isInternal) continue
      if (body.value.includes(`@${mentionHandle(person)}`)) form.append('mentions', person.id)
    }
    for (const file of files.value) form.append('files', file)
    const comment = await $fetch<CommentDTO>(props.endpoint, { method: 'POST', body: form })
    // Drop the sent text; keep anything typed after it while it was sending.
    if (body.value.startsWith(sent.body)) body.value = body.value.slice(sent.body.length).trimStart()
    if (!body.value) mentioned.value = new Map()
    if (files.value === sent.files) files.value = []
    emit('posted', comment)
  } catch (e) {
    toast.add({ color: 'error', title: errorMessage(e, 'Could not post the comment') })
  } finally {
    sending.value = false
  }
}

function onDrop(event: DragEvent) {
  dragging.value = false
  chips.value?.add(event.dataTransfer?.files ?? null)
}

function onPaste(event: ClipboardEvent) {
  if (event.clipboardData?.files.length) {
    event.preventDefault()
    chips.value?.add(event.clipboardData.files)
  }
}
</script>

<template>
  <div
    class="relative rounded-xl ring transition"
    :class="[
      // The same colours as the comment once posted (CommentItem): amber for an internal note, plain for a reply.
      internal ? 'bg-amber-50/80 ring-amber-400 focus-within:ring-amber-500 dark:bg-amber-950/25 dark:ring-amber-500/70 dark:focus-within:ring-amber-500' : 'bg-default ring-default focus-within:ring-primary',
      dragging && 'ring-2 ring-primary',
    ]"
    @dragover.prevent="dragging = true"
    @dragleave="dragging = false"
    @drop.prevent="onDrop"
  >
    <div v-if="showSwitch || internal || outward" class="flex flex-wrap items-center gap-2 border-b px-2 py-1.5" :class="internal ? 'border-amber-200 dark:border-amber-900' : 'border-default'">
      <UTabs
        v-if="showSwitch"
        v-model="mode"
        :items="modeItems"
        :content="false"
        size="xs"
        variant="pill"
        color="neutral"
        aria-label="Comment type"
      />
      <p v-if="internal" class="flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-300">
        <UIcon name="i-lucide-lock" class="size-3.5" />
        Internal note — only your team can see this
      </p>
      <p v-else-if="outward" class="flex items-center gap-1 text-xs text-muted">
        <UIcon name="i-lucide-eye" class="size-3.5" />
        Reply — visible to {{ audience ?? 'people outside the team' }}
      </p>
    </div>
    <UTextarea
      ref="textarea"
      v-model="body"
      :placeholder="internal ? 'Write an internal note… only the team sees it' : (placeholder ?? 'Write a comment… use @ to mention someone')"
      :rows="parentId ? 2 : 3"
      autoresize
      :maxrows="14"
      variant="none"
      class="w-full"
      :autofocus="autofocus"
      @input="updateQuery"
      @click="updateQuery"
      @keydown="onKeydown"
      @paste="onPaste"
    />

    <ul
      v-if="matches.length"
      class="absolute bottom-full left-3 z-20 mb-1 w-64 overflow-hidden rounded-lg bg-default py-1 shadow-lg ring ring-default"
      role="listbox"
    >
      <li v-for="(person, index) in matches" :key="person.id" role="option" :aria-selected="index === highlighted">
        <button
          type="button"
          class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm"
          :class="index === highlighted ? 'bg-elevated text-highlighted' : 'text-default'"
          @mousedown.prevent="pick(person)"
          @mouseenter="highlighted = index"
        >
          <UserAvatar :user="person" size="2xs" />
          <span class="truncate">{{ person.name }}</span>
          <span v-if="person.username && person.username !== person.name" class="truncate text-xs text-muted">@{{ person.username }}</span>
          <UBadge v-if="mixed && person.isInternal" label="Team" size="sm" variant="soft" class="ml-auto" />
        </button>
      </li>
    </ul>

    <div v-if="canMirrorConversation || canMirrorTasks" class="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 pb-2 text-xs text-muted">
      <span>Also post to</span>
      <UCheckbox
        v-if="canMirrorConversation"
        :model-value="mirrorPrefs.conversation"
        size="sm"
        :label="internal ? `Conversation with ${mirror!.conversation} (as a note)` : `Conversation with ${mirror!.conversation}`"
        @update:model-value="(v) => setMirror('conversation', v)"
      />
      <UCheckbox
        v-if="canMirrorTasks"
        :model-value="mirrorPrefs.tasks"
        size="sm"
        :label="mirror!.tasks.length === 1 ? `Task ${mirror!.tasks[0]}` : `Tasks ${mirror!.tasks.join(', ')}`"
        @update:model-value="(v) => setMirror('tasks', v)"
      />
    </div>

    <div v-if="canPostToTicket" class="space-y-1 px-3 pb-2 text-xs text-muted">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <UCheckbox
          :model-value="toTicket"
          size="sm"
          :label="`Also post to ticket ${ticketRef}`"
          @update:model-value="(v) => setMirror('ticket', v)"
        />
        <URadioGroup
          v-if="toTicket"
          v-model="ticketAs"
          :items="ticketAsItems"
          orientation="horizontal"
          size="xs"
          aria-label="Post to the ticket"
        />
      </div>
      <p v-if="toTicket && ticket!.internalOnly" class="flex items-center gap-1 text-amber-800 dark:text-amber-300">
        <UIcon name="i-lucide-lock" class="size-3.5 shrink-0" />
        This comment is internal, so it can only go to the ticket as an internal note.
      </p>
      <div v-else-if="toTicket && ticketAs === 'reply'" class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p class="flex items-center gap-1">
          <UIcon name="i-lucide-eye" class="size-3.5 shrink-0" />
          The reply is visible to the people outside the team who can see the ticket.
        </p>
        <UCheckbox
          v-if="canTicketConversation"
          :model-value="mirrorPrefs.ticketConversation !== false"
          size="sm"
          :label="`and to the conversation with ${ticket!.conversation}`"
          @update:model-value="(v) => setMirror('ticketConversation', v)"
        />
      </div>
    </div>

    <div class="flex items-center gap-2 border-t px-2 py-1.5" :class="internal ? 'border-amber-200 dark:border-amber-900' : 'border-default'">
      <FileChips ref="chips" v-model="files" :disabled="sending" class="flex-1" />
      <UDropdownMenu v-if="aiOn" :items="aiItems" :content="{ align: 'end' }">
        <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-sparkles" label="AI" :loading="writing" aria-label="AI writing help" />
      </UDropdownMenu>
      <span class="hidden text-xs text-dimmed sm:inline">Ctrl + Enter</span>
      <UButton v-if="parentId" size="sm" color="neutral" variant="ghost" label="Cancel" @click="emit('cancel')" />
      <UButton
        size="sm"
        :loading="sending"
        :disabled="!body.trim() && !files.length"
        :color="internal ? 'warning' : 'primary'"
        :icon="internal ? 'i-lucide-lock' : outward ? 'i-lucide-send' : undefined"
        :label="internal ? 'Add note' : parentId ? 'Reply' : (submitLabel ?? 'Comment')"
        @click="submit"
      />
    </div>
  </div>
</template>
