<script setup lang="ts">
/**
 * Hand-off to a project: asks whether the ticket's thread comes along as task comments, and warns when the ticket
 * already went to a project, so the same work doesn't land on a board twice by accident.
 */
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  /** References of the tasks already made from the ticket, e.g. `WEB-35`. */
  existing: string[]
  /** Project the new task would go to. */
  projectName: string
  /** Replies and internal notes on the ticket, when known (the list doesn't load them). */
  replyCount?: number
  noteCount?: number
  loading?: boolean
}>()
const emit = defineEmits<{ confirm: [options: { copyComments: boolean; includeNotes: boolean }] }>()

const copyComments = ref(true)
const includeNotes = ref(true)
const again = computed(() => props.existing.length > 0)
const known = computed(() => props.replyCount !== undefined && props.noteCount !== undefined)
const hasThread = computed(() => !known.value || props.replyCount! + props.noteCount! > 0)
const repliesLabel = computed(() => (known.value ? `Copy ${props.replyCount} repl${props.replyCount === 1 ? 'y' : 'ies'} as comments` : 'Copy the replies as comments'))
const notesLabel = computed(() => (known.value ? `Include ${props.noteCount} internal note${props.noteCount === 1 ? '' : 's'}` : 'Include internal notes'))
</script>

<template>
  <UModal v-model:open="open" :title="again ? 'Create another task?' : `Create a task in ${projectName}`">
    <template #body>
      <div class="space-y-4 text-sm">
        <p v-if="again">
          This ticket already has
          <template v-for="(ref, i) in existing" :key="ref">
            <span class="font-mono font-medium text-highlighted">{{ ref }}</span>{{ i < existing.length - 2 ? ', ' : i === existing.length - 2 ? ' and ' : '' }}
          </template>. Create another task for it in <span class="font-medium text-highlighted">{{ projectName }}</span>?
        </p>
        <p v-else class="text-muted">The task gets the ticket’s title and description, and links back to the ticket.</p>
        <template v-if="hasThread">
          <UCheckbox
            v-model="copyComments"
            :label="repliesLabel"
            description="With their authors, times and files. Copied comments are not sent to GitHub."
          />
          <UCheckbox
            v-if="!known || noteCount"
            v-model="includeNotes"
            :disabled="!copyComments"
            :label="notesLabel"
            description="Marked internal on the task, and never sent to GitHub."
          />
        </template>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Cancel" @click="open = false" />
        <UButton
          :color="again ? 'warning' : 'primary'"
          :icon="again ? 'i-lucide-copy-plus' : 'i-lucide-folder-input'"
          :label="again ? 'Create another task' : 'Create task'"
          :loading="loading"
          @click="emit('confirm', { copyComments, includeNotes: copyComments && includeNotes })"
        />
      </div>
    </template>
  </UModal>
</template>
