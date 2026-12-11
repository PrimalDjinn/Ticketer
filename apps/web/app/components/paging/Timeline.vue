<script setup lang="ts">
/** A page's timeline: why it opened, every delivery (who, where, how it went), reminders, escalation, who acted. */
const props = defineProps<{ pageId: string | null }>()
const open = defineModel<boolean>('open', { default: false })

interface Timeline {
  page: PageDTO
  timeline: {
    log: { id: number; type: string; actor: string | null; via: string | null; note: string | null; at: string }[]
    deliveries: {
      id: string
      person: string
      channel: string
      kind: string
      reason: string
      status: string
      attempts: number
      error: string | null
      at: string
      nextAttemptAt: string | null
    }[]
  }
}
const data = ref<Timeline | null>(null)
const failed = ref('')
// Each load has a number; only the latest one's answer counts, so a slow answer for an earlier page can't replace the
// page someone opened since.
let latest = 0
async function load() {
  const id = props.pageId
  if (!id) return
  const n = ++latest
  failed.value = ''
  if (data.value && data.value.page.id !== id) data.value = null
  try {
    const answer = await $fetch<Timeline>(`/api/pages/${id}`)
    if (n === latest) data.value = answer
  } catch (e) {
    if (n === latest) failed.value = errorMessage(e)
  }
}
watch(
  () => [open.value, props.pageId],
  () => {
    if (open.value) load()
  },
  { immediate: true },
)
onRealtime('page.updated', (p) => {
  if (open.value && p.id === props.pageId) load()
})

const LOG: Record<string, string> = {
  opened: 'Paged',
  held: 'Not paged',
  raised: 'Severity raised',
  reminded: 'Reminder sent',
  escalated: 'Escalated to admins',
  acknowledged: 'Acknowledged',
  resolved: 'Resolved',
  not_urgent: 'Marked not urgent',
}
const KIND: Record<string, string> = {
  page: 'Page',
  reminder: 'Reminder',
  escalation: 'Escalation',
  update: 'Severity update',
  acknowledged: 'Acknowledged notice',
  resolved: 'Resolved notice',
  summary: 'Summary',
}
const CHANNEL: Record<string, string> = {
  telegram: 'Telegram',
  ntfy: 'ntfy',
  webpush: 'Browser push',
  app: 'Phone app',
}
const STATUS: Record<string, { label: string; color: 'success' | 'error' | 'warning' | 'neutral' | 'info' }> = {
  sent: { label: 'Sent', color: 'success' },
  pending: { label: 'Retrying', color: 'warning' },
  held: { label: 'Held for quiet hours', color: 'info' },
  failed: { label: 'Failed', color: 'error' },
  skipped: { label: 'Skipped', color: 'neutral' },
}
const VIA: Record<string, string> = {
  app: 'in Tenzi',
  telegram: 'from Telegram',
  link: 'from a link',
  system: 'by Tenzi',
}
const reasonLabel = (r: string) =>
  r in routeReasonMeta
    ? routeReasonMeta[r as RouteReason].label
    : r === 'reminder'
      ? 'Reminder'
      : r === 'raised'
        ? 'Already paged'
        : r === 'acknowledged' || r === 'resolved'
          ? 'Was paged'
          : r
const decision = computed(() => {
  const d = data.value?.page.decision ?? {}
  const by =
    d.declaredBy === 'customer'
      ? 'A customer chose the urgency'
      : d.declaredBy === 'guest'
        ? 'A guest chose the urgency'
        : d.declaredBy === 'monitor'
          ? 'The monitor went down'
          : d.manual
            ? 'Someone on the team pressed Page the team'
            : 'Someone on the team set the urgency'
  const ai =
    d.aiCheck === 'off' && (d.declaredBy === 'customer' || d.declaredBy === 'guest')
      ? ' (no AI check yet: the limits for customers apply)'
      : ''
  return `${by}${ai}.${typeof d.held === 'string' ? ` Held: ${d.held}.` : ''}`
})
</script>

<template>
  <UModal v-model:open="open" title="Page timeline" :ui="{ content: 'sm:max-w-3xl' }">
    <template #body>
      <UAlert v-if="failed" color="error" variant="subtle" :title="failed" />
      <p v-else-if="!data" class="text-sm text-muted">Loading…</p>
      <div v-else class="space-y-6 text-sm">
        <div class="space-y-1">
          <p class="font-medium text-highlighted">
            <NuxtLink :to="data.page.subject.link" class="hover:underline">{{ data.page.subject.label }}</NuxtLink>
          </p>
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              :color="data.page.severity === 'critical' ? 'error' : 'warning'"
              variant="soft"
              :label="pageSeverityMeta[data.page.severity].label"
            />
            <UBadge
              :color="pageStateMeta[data.page.state].color"
              variant="subtle"
              :label="pageStateMeta[data.page.state].label"
            />
            <span class="text-muted">{{ decision }}</span>
          </div>
          <p v-if="data.page.reason" class="text-muted">Reason: {{ data.page.reason }}</p>
        </div>

        <section>
          <h3 class="mb-2 font-medium text-highlighted">What happened</h3>
          <ol class="space-y-1.5">
            <li v-for="e in data.timeline.log" :key="e.id" class="flex gap-3">
              <NuxtTime
                :datetime="e.at"
                time-style="short"
                date-style="short"
                class="shrink-0 text-muted tabular-nums"
              />
              <span>
                <strong>{{ LOG[e.type] ?? e.type }}</strong>
                <template v-if="e.actor"> by {{ e.actor }}</template>
                <template v-if="e.via && e.via !== 'system'"> {{ VIA[e.via] ?? e.via }}</template>
                <span v-if="e.note" class="text-muted">: {{ e.note }}</span>
              </span>
            </li>
          </ol>
        </section>

        <section>
          <h3 class="mb-2 font-medium text-highlighted">Deliveries</h3>
          <p v-if="!data.timeline.deliveries.length" class="text-muted">
            None: nobody had a channel that takes this page. In-app notifications still went out.
          </p>
          <div v-else class="overflow-x-auto">
            <table class="w-full text-left">
              <thead class="text-xs text-muted">
                <tr>
                  <th class="py-1 pr-3 font-medium">When</th>
                  <th class="py-1 pr-3 font-medium">Who</th>
                  <th class="py-1 pr-3 font-medium">Where</th>
                  <th class="py-1 pr-3 font-medium">What</th>
                  <th class="py-1 font-medium">How it went</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="d in data.timeline.deliveries" :key="d.id" class="align-top">
                  <td class="py-1.5 pr-3 whitespace-nowrap text-muted tabular-nums">
                    <NuxtTime :datetime="d.at" time-style="short" />
                  </td>
                  <td class="py-1.5 pr-3">
                    {{ d.person }}
                    <p class="text-xs text-muted">{{ reasonLabel(d.reason) }}</p>
                  </td>
                  <td class="py-1.5 pr-3">{{ CHANNEL[d.channel] ?? d.channel }}</td>
                  <td class="py-1.5 pr-3">{{ KIND[d.kind] ?? d.kind }}</td>
                  <td class="py-1.5">
                    <UBadge
                      :color="STATUS[d.status]?.color ?? 'neutral'"
                      variant="subtle"
                      size="sm"
                      :label="STATUS[d.status]?.label ?? d.status"
                    />
                    <p v-if="d.error && d.status !== 'sent'" class="mt-0.5 text-xs text-muted">{{ d.error }}</p>
                    <p v-if="d.nextAttemptAt" class="mt-0.5 text-xs text-muted">
                      Next: <NuxtTime :datetime="d.nextAttemptAt" time-style="short" />
                    </p>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </template>
  </UModal>
</template>
