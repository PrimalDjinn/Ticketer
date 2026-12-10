<script setup lang="ts">
/** Settings → Push notifications: how much goes into pushes to the app on phones, and how they are delivered. */
definePageMeta({ middleware: ['auth', 'admin'] })

type Content = 'title' | 'first_line'
interface PushSettingsView {
  content: Content
  transport: {
    fcm: 'relay' | 'direct' | null
    apns: 'relay' | null
    relayHost: string | null
    fcmProject: string | null
    problem: string | null
  }
  devices: { fcm: number; apns: number; unifiedpush: number }
}

const toast = useToast()
const { data, refresh } = await useFetch<PushSettingsView>('/api/settings/push')

const content = ref<Content>('title')
watch(data, (value) => value && (content.value = value.content), { immediate: true })

const options: { value: Content; label: string; description: string }[] = [
  {
    value: 'title',
    label: 'Title only',
    description: 'What happened and where, such as “Jane replied on #12 “Printer jams””. Nothing anyone wrote.',
  },
  {
    value: 'first_line',
    label: 'Title and first line',
    description: 'Also the first line of the reply or message, as the notification shows it in the app.',
  },
]

const delivery = computed(() => {
  const t = data.value?.transport
  if (!t) return []
  return [
    {
      label: 'Android (Firebase Cloud Messaging)',
      value:
        t.fcm === 'direct'
          ? `Directly, with the Firebase project ${t.fcmProject}`
          : t.fcm === 'relay'
            ? `Through the push relay at ${t.relayHost}`
            : 'Off: no push relay is set up',
      ok: !!t.fcm,
    },
    {
      label: 'iPhone and iPad (Apple Push Notification service)',
      value: t.apns ? `Through the push relay at ${t.relayHost}` : 'Off: no push relay is set up',
      ok: !!t.apns,
    },
    {
      label: 'Android with UnifiedPush (for example ntfy)',
      value: 'Straight to the phone’s distributor; no relay needed',
      ok: true,
    },
  ]
})
const phones = computed(() => {
  const d = data.value?.devices
  return d ? d.fcm + d.apns + d.unifiedpush : 0
})

const saving = ref(false)
async function save() {
  saving.value = true
  try {
    await $fetch('/api/settings/push', { method: 'PUT', body: { content: content.value } })
    toast.add({ title: 'Push settings saved', color: 'success' })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not save'), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div v-if="data" class="space-y-8">
    <div>
      <h1 class="text-lg font-semibold text-highlighted">Push notifications</h1>
      <p class="text-sm text-muted">
        People who use the desktop and mobile app get their notifications on their phones. Pushes pass through Google or
        Apple, so they carry little: the workspace's name, one line about what happened, and the page to open.
      </p>
    </div>

    <section class="space-y-4">
      <h2 class="text-sm font-semibold text-highlighted">What pushes say</h2>
      <URadioGroup v-model="content" :items="options" aria-label="What pushes say" />
      <p class="text-xs text-muted">
        People outside the team only ever get pushes about what they can see. Internal notes never reach them.
      </p>
      <UButton label="Save" :loading="saving" :disabled="content === data.content" @click="save" />
    </section>

    <section class="space-y-3">
      <h2 class="text-sm font-semibold text-highlighted">Delivery</h2>
      <UAlert
        v-if="data.transport.problem"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="data.transport.problem"
      />
      <ul class="divide-y divide-default rounded-lg border border-default">
        <li v-for="row in delivery" :key="row.label" class="flex items-start gap-3 px-4 py-3">
          <UIcon
            :name="row.ok ? 'i-lucide-circle-check' : 'i-lucide-circle-minus'"
            class="mt-0.5 size-5 shrink-0"
            :class="row.ok ? 'text-success' : 'text-muted'"
          />
          <div class="min-w-0">
            <p class="text-sm font-medium text-highlighted">{{ row.label }}</p>
            <p class="text-xs text-muted">{{ row.value }}</p>
          </div>
        </li>
      </ul>
      <p class="text-xs text-muted">
        The relay is set with NUXT_PUSH_RELAY_URL and NUXT_PUSH_RELAY_KEY, and FCM directly with
        NUXT_FCM_SERVICE_ACCOUNT.
        {{ phones }} {{ phones === 1 ? 'phone is' : 'phones are' }} registered for pushes.
      </p>
    </section>
  </div>
</template>
