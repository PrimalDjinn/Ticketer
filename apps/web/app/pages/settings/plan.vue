<script setup lang="ts">
/** Settings → Plan (managed mode only): the plan, usage against its limits, and a link to the hosting service's console. */
definePageMeta({ middleware: ['auth', 'admin'] })
useSeoMeta({ title: 'Plan · Settings' })

const { data: plan } = await useFetch<PlanView>('/api/settings/plan', { key: 'settings-plan' })
// Self-hosted instances have no plan: back to the overview.
if (plan.value && !plan.value.managed) await navigateTo('/settings', { replace: true })
const managed = computed(() => (plan.value?.managed ? plan.value : null))
const notice = computed(() => planBanner(plan.value))

const statusBadge = computed(() => {
  const p = managed.value
  if (!p) return null
  return p.status === 'active'
    ? { color: 'success' as const, label: 'Active' }
    : p.status === 'grace'
      ? { color: 'warning' as const, label: 'Renewal pending' }
      : { color: 'error' as const, label: 'Not verified' }
})
const barColor = (u: PlanUsage) =>
  u.ratio === null ? 'neutral' : u.ratio >= 1 ? 'error' : u.ratio >= 0.9 ? 'warning' : 'primary'
const interval = (sec: number) => (sec >= 60 ? `${Math.round(sec / 60)} min` : `${sec} s`)
</script>

<template>
  <div v-if="managed" class="space-y-8">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="flex items-center gap-2 text-lg font-semibold text-highlighted">
          {{ managed.plan.name }} plan
          <UBadge v-if="statusBadge" :color="statusBadge.color" variant="subtle" :label="statusBadge.label" />
        </h1>
        <p class="text-sm text-muted">This workspace is hosted and managed by {{ managed.managedBy }}.</p>
      </div>
      <UButton
        v-if="managed.consoleUrl"
        :to="managed.consoleUrl"
        external
        target="_blank"
        label="Manage plan"
        icon="i-lucide-external-link"
        trailing
        color="neutral"
        variant="outline"
      />
    </div>

    <UAlert
      v-if="notice"
      :color="notice.color"
      variant="subtle"
      icon="i-lucide-gauge"
      :title="notice.title"
      :description="notice.description"
    />

    <section class="space-y-4">
      <h2 class="text-sm font-semibold text-highlighted">Usage</h2>
      <ul class="space-y-4">
        <li v-for="u in managed.usage" :key="u.name" class="space-y-1.5">
          <div class="flex items-baseline justify-between gap-4 text-sm">
            <span class="text-highlighted">{{ PLAN_LIMIT_LABELS[u.name] }}</span>
            <span class="text-muted tabular-nums">
              {{ formatPlanAmount(u.name, u.used) }}
              <template v-if="u.max !== null"> of {{ formatPlanAmount(u.name, u.max) }}</template>
              <template v-else> · no limit</template>
              <template v-if="u.pending"> · {{ u.pending }} invited</template>
            </span>
          </div>
          <UProgress
            v-if="u.max !== null"
            :model-value="Math.min(100, Math.round((u.ratio ?? 0) * 100))"
            :color="barColor(u)"
            size="sm"
          />
        </li>
      </ul>
      <p v-if="managed.monitorMinIntervalSec" class="text-sm text-muted">
        Monitors check at most every {{ interval(managed.monitorMinIntervalSec) }}.
      </p>
      <p class="text-xs text-muted">
        Limits only stop adding more: everything you already have keeps working, and you can always remove things.
      </p>
    </section>

    <section class="space-y-3 rounded-lg border border-default p-4">
      <div>
        <h2 class="text-sm font-semibold text-highlighted">Export or delete the workspace</h2>
        <p class="text-sm text-muted">
          Download all the workspace's data in
          <NuxtLink to="/settings/export" class="text-primary hover:underline">Export data</NuxtLink>. Deleting the
          whole workspace is handled by {{ managed.managedBy }}, in the account console.
        </p>
      </div>
      <UButton
        v-if="managed.consoleUrl"
        :to="managed.consoleUrl"
        external
        target="_blank"
        label="Open the console"
        icon="i-lucide-external-link"
        trailing
        color="neutral"
        variant="outline"
      />
      <p v-else class="text-sm text-muted">Contact {{ managed.managedBy }}.</p>
    </section>
  </div>
</template>
