<script setup lang="ts">
/**
 * Asked after a task made from a support ticket is completed: resolve (or close) the ticket, and close the
 * conversation it came from. Both start ticked when they are still open; nothing changes unless confirmed.
 */
const { pending } = useTaskDonePrompt()
const toast = useToast()

const closeTicket = ref(true)
const ticketStatus = ref<'Resolved' | 'Closed'>('Resolved')
const closeConversation = ref(true)
const saving = ref(false)

const ticketOpen = computed(() => !!pending.value && !['Resolved', 'Closed'].includes(pending.value.support.ticket.status))
const conversationOpen = computed(() => pending.value?.support.conversation?.status === 'open')
const statusItems = [
  { label: 'Resolved', value: 'Resolved' },
  { label: 'Closed', value: 'Closed' },
]

const open = computed({
  get: () => !!pending.value,
  set: (value: boolean) => {
    if (!value) pending.value = null
  },
})
watch(pending, (value) => {
  if (!value) return
  closeTicket.value = true
  ticketStatus.value = 'Resolved'
  closeConversation.value = true
})

async function confirm() {
  const current = pending.value
  if (!current) return
  saving.value = true
  const done: string[] = []
  try {
    if (ticketOpen.value && closeTicket.value) {
      await $fetch(`/api/tickets/${current.support.ticket.id}`, { method: 'PATCH', body: { status: ticketStatus.value } })
      done.push(`ticket #${shortRef(current.support.ticket.reference)} ${ticketStatus.value.toLowerCase()}`)
    }
    if (conversationOpen.value && closeConversation.value && current.support.conversation) {
      await $fetch(`/api/conversations/${current.support.conversation.id}`, { method: 'PATCH', body: { status: 'closed' } })
      done.push('conversation closed')
    }
    if (done.length) toast.add({ title: done.join(', ').replace(/^./, (c) => c.toUpperCase()), icon: 'i-lucide-circle-check', color: 'success' })
    pending.value = null
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="pending ? `${pending.task.ref} is done` : 'Task done'" description="It came from support. Close the support side too?">
    <template #body>
      <div v-if="pending" class="space-y-4 text-sm">
        <div v-if="ticketOpen" class="flex flex-wrap items-start gap-3">
          <UCheckbox v-model="closeTicket" class="min-w-0 flex-1" :label="`Ticket #${shortRef(pending.support.ticket.reference)}: ${pending.support.ticket.title}`" :description="`Now ${pending.support.ticket.status.toLowerCase()}. The reporter is told about the change.`" />
          <USelect v-model="ticketStatus" :items="statusItems" :disabled="!closeTicket" size="sm" class="w-32" aria-label="New ticket status" />
        </div>
        <UCheckbox
          v-if="conversationOpen && pending.support.conversation"
          v-model="closeConversation"
          :label="`Conversation with ${pending.support.conversation.customerName}`"
          description="Closes it in the support inbox. A new message from them opens it again."
        />
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Leave them open" @click="open = false" />
        <UButton icon="i-lucide-circle-check" label="Close selected" :disabled="!(ticketOpen && closeTicket) && !(conversationOpen && closeConversation)" :loading="saving" @click="confirm" />
      </div>
    </template>
  </UModal>
</template>
