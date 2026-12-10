<script setup lang="ts">
/** **Page the team** about a ticket or a monitor: a severity and an optional reason. */
const props = defineProps<{ subjectType: 'ticket' | 'monitor'; subjectId: number; label: string }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ paged: [page: PageDTO] }>()
const toast = useToast()

const severity = ref<PageSeverity>('critical')
const reason = ref('')
const sending = ref(false)
const error = ref('')
watch(open, (o) => {
  if (!o) return
  severity.value = 'critical'
  reason.value = ''
  error.value = ''
})

async function send() {
  sending.value = true
  error.value = ''
  try {
    const page = await $fetch<PageDTO>('/api/pages', {
      method: 'POST',
      body: {
        subjectType: props.subjectType,
        subjectId: props.subjectId,
        severity: severity.value,
        reason: reason.value.trim() || null,
      },
    })
    open.value = false
    toast.add({
      title: page.people ? `Paged ${page.people} ${page.people === 1 ? 'person' : 'people'}` : 'Paged the team',
      description: 'Their own channels get it now; it repeats until someone acknowledges it.',
      color: 'success',
    })
    emit('paged', page)
  } catch (e) {
    error.value = errorMessage(e, 'Couldn’t page the team')
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" title="Page the team" :description="label">
    <template #body>
      <form id="page-team-form" class="space-y-4" @submit.prevent="send">
        <URadioGroup
          v-model="severity"
          legend="Severity"
          :items="[
            {
              value: 'critical',
              label: 'Critical',
              description: 'Wakes people: goes through quiet hours for everyone who kept Still send Critical on.',
            },
            { value: 'urgent', label: 'Urgent', description: 'Waits for quiet hours to end.' },
          ]"
        />
        <UFormField
          label="Reason"
          hint="Optional"
          help="Shown in Ticketer, and in pages to people who chose Standard content."
        >
          <UTextarea
            v-model="reason"
            :rows="2"
            :maxlength="300"
            class="w-full"
            placeholder="Checkout is failing for every customer"
          />
        </UFormField>
        <p class="text-xs text-muted">
          It goes to people on call and everyone whose paging preferences take this severity. With nobody else, it goes
          to every admin.
        </p>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="error" />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Cancel" color="neutral" variant="ghost" @click="open = false" />
        <UButton
          type="submit"
          form="page-team-form"
          color="error"
          icon="i-lucide-siren"
          label="Page the team"
          :loading="sending"
        />
      </div>
    </template>
  </UModal>
</template>
