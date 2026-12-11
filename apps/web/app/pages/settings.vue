<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

/** Admin settings: the shared panel and menu; each section is a child page under pages/settings/. */
definePageMeta({ middleware: ['auth', 'admin'] })
useSeoMeta({ title: 'Settings' })

// Managed mode only: the plan (self-hosted instances get `{ managed: false }` and no Plan section).
const { data: plan } = await useFetch<PlanView>('/api/settings/plan', { key: 'settings-plan' })
const planNotice = computed(() => planBanner(plan.value))

/**
 * Grouped as the shared catalog says (app/utils/destinations.ts): a side menu on wide screens, a dropdown on phones and
 * tablets. Plan & usage comes first on a hosted service.
 */
const route = useRoute()
const sections = computed(() =>
  settingsSections({ internal: true, staff: true, admin: true, managed: !!plan.value?.managed }),
)
const groups = computed<{ label: string; items: NavigationMenuItem[] }[]>(() => [
  { label: '', items: [{ label: 'Overview', icon: 'i-lucide-layout-grid', to: '/settings', exact: true }] },
  ...SETTINGS_GROUPS.map((group) => ({
    label: group,
    items: sections.value
      .filter((x) => x.group === group)
      .map((x) => ({ label: x.label, icon: x.icon, to: x.to, active: route.path === x.to })),
  })).filter((g) => g.items.length),
])
const flat = computed(() => groups.value.flatMap((g) => g.items))

// Phones and tablets: pick the section from a dropdown, grouped like the side menu.
const current = computed(
  () =>
    [...flat.value]
      .reverse()
      .find((i) => (i.to === '/settings' ? route.path === '/settings' : route.path.startsWith(String(i.to)))) ??
    flat.value[0]!,
)
const pickerItems = computed(() =>
  groups.value.flatMap((g, gi) => [
    ...(g.label ? [{ type: 'label' as const, label: g.label }] : []),
    ...g.items.map((i) => ({ label: String(i.label), value: String(i.to), icon: i.icon as string })),
    ...(gi < groups.value.length - 1 ? [{ type: 'separator' as const }] : []),
  ]),
)
</script>

<template>
  <UDashboardPanel id="settings">
    <template #header>
      <AppNavbar title="Settings" />
      <!-- Phones and tablets: a dropdown of the sections -->
      <UDashboardToolbar class="lg:hidden">
        <USelect
          :model-value="String(current.to)"
          :items="pickerItems"
          :icon="current.icon as string"
          class="my-1.5 w-full max-sm:min-h-11 sm:w-72"
          aria-label="Settings section"
          @update:model-value="(to) => navigateTo(String(to))"
        />
      </UDashboardToolbar>
    </template>
    <template #body>
      <div class="mx-auto flex w-full max-w-6xl gap-10">
        <!-- Wide screens: a grouped side menu -->
        <nav class="sticky top-0 hidden w-52 shrink-0 self-start lg:block" aria-label="Settings">
          <div v-for="g in groups" :key="g.label || 'top'" class="mb-5">
            <p v-if="g.label" class="mb-1 px-2.5 text-xs font-medium text-dimmed">{{ g.label }}</p>
            <UNavigationMenu :items="g.items" orientation="vertical" highlight />
          </div>
        </nav>
        <div class="min-w-0 max-w-3xl flex-1">
          <UAlert
            v-if="planNotice && route.path !== '/settings/plan'"
            :color="planNotice.color"
            variant="subtle"
            icon="i-lucide-gauge"
            :title="planNotice.title"
            :description="planNotice.description"
            :actions="[{ label: 'See plan', to: '/settings/plan', color: 'neutral', variant: 'outline' }]"
            class="mb-6"
          />
          <NuxtPage />
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>
