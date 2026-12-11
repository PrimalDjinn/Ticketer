<script setup lang="ts">
/** Settings → Export data: download everything in the workspace as a ZIP file. See docs/admin/export-data.md. */
definePageMeta({ middleware: ['auth', 'admin'] })

interface ExportView {
  id: string
  status: 'queued' | 'running' | 'done' | 'failed' | 'expired'
  via: 'admin' | 'control'
  progress: { phase: string; tablesDone: number; tablesTotal: number; rows: number; files: number; bytes: number }
  size: number | null
  error: string | null
  createdAt: string
  finishedAt: string | null
  expiresAt: string | null
  fileName: string
  download: { url: string; expiresAt: string } | null
}

const toast = useToast()
const { data, refresh } = await useFetch<{ exports: ExportView[] }>('/api/settings/export', {
  default: () => ({ exports: [] }),
})

const active = computed(() => data.value.exports.find((e) => e.status === 'queued' || e.status === 'running') ?? null)

// While an export runs, check on it every few seconds.
let timer: ReturnType<typeof setInterval> | undefined
watch(
  active,
  (running) => {
    if (import.meta.server) return
    if (running && !timer) timer = setInterval(() => refresh(), 3000)
    if (!running && timer) {
      clearInterval(timer)
      timer = undefined
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => timer && clearInterval(timer))

const starting = ref(false)
async function start() {
  starting.value = true
  try {
    const result = await $fetch<{ created: boolean }>('/api/settings/export', { method: 'POST' })
    toast.add({ title: result.created ? 'Export started' : 'An export is already running', color: 'success' })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not start the export'), color: 'error' })
  } finally {
    starting.value = false
  }
}

/** Links work for 15 minutes: get a fresh one before following it. */
async function download(id: string) {
  await refresh()
  const url = data.value.exports.find((e) => e.id === id)?.download?.url
  if (url) window.location.assign(url)
  else toast.add({ title: 'This export is no longer available', color: 'error' })
}

function progressText(e: ExportView) {
  const p = e.progress
  if (p.phase === 'queued') return 'Waiting to start'
  if (p.phase === 'tables')
    return `Copying data: ${p.tablesDone} of ${p.tablesTotal} tables, ${p.rows.toLocaleString()} rows`
  if (p.phase === 'files') return `Copying files: ${p.files.toLocaleString()} so far (${formatPlanBytes(p.bytes)})`
  return 'Finishing the archive'
}

const statusLabel: Record<ExportView['status'], { label: string; color: 'neutral' | 'info' | 'success' | 'error' }> = {
  queued: { label: 'Waiting', color: 'info' },
  running: { label: 'Running', color: 'info' },
  done: { label: 'Ready', color: 'success' },
  failed: { label: 'Failed', color: 'error' },
  expired: { label: 'Expired', color: 'neutral' },
}

const when = (value: string | null) => (value ? new Date(value).toLocaleString() : '')
</script>

<template>
  <div class="space-y-8">
    <div>
      <h1 class="text-lg font-semibold text-highlighted">Export data</h1>
      <p class="text-sm text-muted">
        Download everything in this workspace as one ZIP file: every ticket, chat, task and setting as data you can read
        or import elsewhere, with all the attached files. Exports take from a few seconds to several minutes, and stay
        available for 7 days.
      </p>
    </div>

    <section class="space-y-3 rounded-lg border border-default p-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <h2 class="text-sm font-semibold text-highlighted">{{ active ? 'Export in progress' : 'New export' }}</h2>
          <p class="text-sm text-muted">
            {{
              active
                ? progressText(active)
                : 'Anyone who is an admin can download it. Starting and downloading an export are recorded in the audit log.'
            }}
          </p>
        </div>
        <UButton v-if="!active" label="Export" icon="i-lucide-archive" :loading="starting" @click="start" />
      </div>
      <UProgress
        v-if="active"
        :model-value="active.progress.phase === 'tables' ? active.progress.tablesDone : null"
        :max="active.progress.tablesTotal"
        size="sm"
      />
    </section>

    <section class="space-y-3">
      <h2 class="text-sm font-semibold text-highlighted">Recent exports</h2>
      <p v-if="!data.exports.length" class="text-sm text-muted">No exports yet.</p>
      <ul v-else class="divide-y divide-default rounded-lg border border-default">
        <li v-for="e in data.exports" :key="e.id" class="flex flex-wrap items-center gap-3 px-4 py-3">
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-highlighted">{{ e.fileName }}</p>
            <p class="text-sm text-muted">
              Started {{ when(e.createdAt) }}{{ e.via === 'control' ? ' by the hosting service' : '' }}
              <template v-if="e.status === 'done'">
                · {{ formatPlanBytes(e.size ?? 0) }} · available until {{ when(e.expiresAt) }}</template
              >
              <template v-else-if="e.status === 'failed' && e.error"> · {{ e.error }}</template>
            </p>
          </div>
          <UBadge :label="statusLabel[e.status].label" :color="statusLabel[e.status].color" variant="subtle" />
          <UButton
            v-if="e.download"
            label="Download"
            icon="i-lucide-download"
            color="neutral"
            variant="outline"
            size="sm"
            @click="download(e.id)"
          />
        </li>
      </ul>
    </section>

    <section class="grid gap-6 sm:grid-cols-2">
      <div class="space-y-2">
        <h2 class="text-sm font-semibold text-highlighted">What's included</h2>
        <ul class="list-disc space-y-1 ps-5 text-sm text-muted">
          <li>People, companies and invitations, with their roles</li>
          <li>Tickets, replies and internal notes, support chats and direct messages</li>
          <li>Projects, tasks, comments, labels, custom fields and history</li>
          <li>Settings, apps, webhooks, automations, monitors and alert channels, without their secrets</li>
          <li>Events, the audit log, AI usage and notifications</li>
          <li>Attachments, profile pictures and the logo, under their original names</li>
        </ul>
      </div>
      <div class="space-y-2">
        <h2 class="text-sm font-semibold text-highlighted">What's left out</h2>
        <ul class="list-disc space-y-1 ps-5 text-sm text-muted">
          <li>Passwords, two-factor secrets, recovery codes and passkeys</li>
          <li>Access tokens, OAuth grants and sign-in sessions</li>
          <li>
            Signing secrets of webhooks, apps and integrations, and stored keys and passwords (shown as “[redacted]”)
          </li>
          <li>Push subscriptions, rate limits and other short-lived records</li>
        </ul>
      </div>
    </section>
  </div>
</template>
