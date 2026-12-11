<script setup lang="ts">
/**
 * PROTOTYPE of the proposed Settings index (design/ux/proposal.md § Settings): eight groups in a side menu, a search box
 * that filters every section, what needs attention first, then each group with one status line per section.
 */
import type { NavigationMenuItem } from '@nuxt/ui'
import { settingsGroups, useDesignRole } from '../mock'
import DesignShell from '../Shell.vue'

definePageMeta({ layout: false })
useSeoMeta({ title: 'Prototype: Settings', robots: 'noindex' })
const { role } = useDesignRole()
role.value = 'admin'

const q = ref('')
const groups = computed(() =>
  settingsGroups
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (i) =>
          !q.value ||
          `${g.label} ${i.label} ${i.status} ${i.aliases ?? ''}`.toLowerCase().includes(q.value.toLowerCase()),
      ),
    }))
    .filter((g) => g.items.length),
)
const problems = computed(() =>
  settingsGroups.flatMap((g) => g.items.filter((i) => i.state === 'attention').map((i) => ({ ...i, group: g.label }))),
)
const menu = computed<{ label: string; items: NavigationMenuItem[] }[]>(() => [
  { label: '', items: [{ label: 'Overview', icon: 'i-lucide-layout-grid', active: true }] },
  ...settingsGroups.map((g) => ({ label: g.label, items: g.items.map((i) => ({ label: i.label, icon: i.icon })) })),
])
</script>

<template>
  <DesignShell title="Settings">
    <div class="mx-auto flex w-full max-w-6xl gap-10">
      <nav class="sticky top-0 hidden w-52 shrink-0 self-start lg:block" aria-label="Settings">
        <div v-for="g in menu" :key="g.label || 'top'" class="mb-4">
          <p v-if="g.label" class="mb-1 px-2.5 text-xs font-medium text-dimmed">{{ g.label }}</p>
          <UNavigationMenu :items="g.items" orientation="vertical" highlight />
        </div>
      </nav>

      <div class="min-w-0 max-w-3xl flex-1 space-y-8">
        <div class="space-y-3">
          <div>
            <h1 class="text-lg font-semibold text-highlighted">Overview</h1>
            <p class="text-sm text-muted">
              Workspace-wide settings. Your own preferences are under <b>Account</b>, in the menu with your name.
            </p>
          </div>
          <UInput
            v-model="q"
            icon="i-lucide-search"
            placeholder="Find a setting: email, two-factor, Slack, reminders…"
            class="w-full"
            aria-label="Find a setting"
          />
        </div>

        <section v-if="!q && problems.length" aria-labelledby="attention">
          <h2 id="attention" class="mb-2 flex items-center gap-2 text-sm font-semibold text-highlighted">
            <UIcon name="i-lucide-triangle-alert" class="size-4 text-warning" /> Needs attention
            <UBadge :label="String(problems.length)" color="warning" variant="subtle" size="sm" />
          </h2>
          <ul class="divide-y divide-default rounded-lg border border-warning/40 bg-warning/5">
            <li v-for="p in problems" :key="p.label" class="flex items-center gap-3 px-4 py-3">
              <UIcon :name="p.icon" class="size-5 text-warning" />
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-highlighted">
                  {{ p.label }} <span class="font-normal text-dimmed">· {{ p.group }}</span>
                </p>
                <p class="truncate text-sm text-muted">{{ p.status }}</p>
              </div>
              <UButton label="Fix" size="sm" color="neutral" variant="outline" trailing-icon="i-lucide-arrow-right" />
            </li>
          </ul>
        </section>

        <section v-for="g in groups" :key="g.label" :aria-label="g.label">
          <h2 class="mb-2 text-sm font-semibold text-highlighted">{{ g.label }}</h2>
          <ul class="divide-y divide-default rounded-lg border border-default">
            <li v-for="i in g.items" :key="i.label">
              <button
                type="button"
                class="flex w-full items-center gap-4 px-4 py-2.5 text-left transition-colors outline-none hover:bg-elevated/50 focus-visible:bg-elevated"
              >
                <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-elevated"
                  ><UIcon :name="i.icon" class="size-5 text-muted"
                /></span>
                <div class="min-w-0 flex-1">
                  <p class="flex items-center gap-2 text-sm font-medium text-highlighted">
                    {{ i.label }}
                    <UBadge v-if="i.moved" :label="i.moved" color="info" variant="soft" size="sm" />
                  </p>
                  <!-- State in words first, then the detail; colour only adds to it. -->
                  <p class="text-sm text-muted sm:truncate">
                    <span v-if="i.state === 'attention'" class="font-medium text-warning">Needs attention: </span>
                    <span v-else-if="i.state === 'optional'" class="text-dimmed">Optional: </span>
                    <span v-else-if="i.state === 'unknown'" class="text-dimmed">Status unknown: </span>
                    {{ i.status }}
                  </p>
                </div>
                <UIcon name="i-lucide-chevron-right" class="size-4 text-dimmed" />
              </button>
            </li>
          </ul>
        </section>
        <UEmpty
          v-if="!groups.length"
          icon="i-lucide-search-x"
          title="No setting matches"
          :description="`Nothing about “${q}”. Your own notifications and paging are under Account.`"
        />
      </div>
    </div>
  </DesignShell>
</template>
