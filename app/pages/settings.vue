<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

/** Admin settings: shared panel and tab bar; each tab is a child page under pages/settings/. */
definePageMeta({ middleware: ['auth', 'admin'] })
useSeoMeta({ title: 'Settings' })

/** Grouped for the side menu on wide screens; one scrolling row on small ones. */
const groups: { label: string; items: NavigationMenuItem[] }[] = [
  { label: '', items: [{ label: 'Overview', icon: 'i-lucide-settings', to: '/settings', exact: true }] },
  {
    label: 'Workspace',
    items: [
      { label: 'Branding', icon: 'i-lucide-palette', to: '/settings/branding' },
      { label: 'Email', icon: 'i-lucide-mail', to: '/settings/email' },
      { label: 'Sign-in', icon: 'i-lucide-key-round', to: '/settings/sign-in' },
      { label: 'Bot protection', icon: 'i-lucide-shield-check', to: '/settings/bot-protection' },
      { label: 'Reminders', icon: 'i-lucide-alarm-clock', to: '/settings/reminders' },
    ],
  },
  {
    label: 'Automation',
    items: [
      { label: 'AI', icon: 'i-lucide-sparkles', to: '/settings/ai' },
      { label: 'Automations', icon: 'i-lucide-workflow', to: '/settings/automations' },
    ],
  },
  {
    label: 'Connections',
    items: [
      { label: 'GitHub', icon: 'i-lucide-github', to: '/settings/github' },
      { label: 'Integrations', icon: 'i-lucide-plug', to: '/settings/integrations' },
      { label: 'Apps', icon: 'i-lucide-blocks', to: '/settings/apps' },
      { label: 'Webhooks', icon: 'i-lucide-webhook', to: '/settings/webhooks' },
      { label: 'API', icon: 'i-lucide-braces', to: '/settings/api' },
    ],
  },
]
const flat = groups.flatMap((g) => g.items)
</script>

<template>
  <UDashboardPanel id="settings">
    <template #header>
      <AppNavbar title="Settings" />
      <!-- Small screens: one row that scrolls sideways, labels in full -->
      <UDashboardToolbar class="lg:hidden">
        <UNavigationMenu :items="flat" highlight class="-mx-1 flex-1 overflow-x-auto" :ui="{ link: 'whitespace-nowrap', linkLabel: 'overflow-visible' }" />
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
          <NuxtPage />
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>
