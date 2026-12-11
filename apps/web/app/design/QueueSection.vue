<script setup lang="ts">
/**
 * PROTOTYPE: one section of the Home queue (DESIGN.md: list row). `take` adds "Take" for staff on unassigned rows.
 * `state` shows the loading (skeleton rows shaped like the content) and error states.
 */
import { kindMeta, type QueueRow } from './mock'

defineProps<{
  title: string
  icon: string
  rows: QueueRow[]
  empty: string
  more?: string
  take?: boolean
  collapsed?: boolean
  /** The one next step when the list is empty. */ emptyAction?: string
  /** Show only the first rows, then a "Show all" link (phones). */
  limit?: number
  state?: 'ready' | 'loading' | 'error'
}>()
</script>

<template>
  <section class="overflow-hidden rounded-[10px] border border-default bg-default" :aria-label="title">
    <header class="flex items-center gap-2 border-b border-default px-4 py-2.5">
      <UIcon :name="icon" class="size-4 text-muted" />
      <h2 class="text-sm font-semibold text-highlighted">{{ title }}</h2>
      <span
        v-if="rows.length && state !== 'loading'"
        class="rounded-full bg-elevated px-2 text-xs leading-5 font-medium text-muted tabular-nums"
        >{{ rows.length }}</span
      >
      <slot name="header" />
      <span v-if="more" class="ml-auto inline-flex items-center gap-1 text-xs text-muted hover:text-highlighted"
        >{{ more }} <UIcon name="i-lucide-arrow-right" class="size-3.5"
      /></span>
    </header>

    <ul v-if="state === 'loading'" class="divide-y divide-default" aria-busy="true" aria-label="Loading">
      <li v-for="n in 3" :key="n" class="flex items-center gap-3 px-4 py-2.5">
        <USkeleton class="size-8 rounded-lg" />
        <span class="flex-1 space-y-1.5"><USkeleton class="h-3.5 w-2/3" /><USkeleton class="h-3 w-1/3" /></span>
        <USkeleton class="h-3 w-8" />
      </li>
    </ul>
    <div v-else-if="state === 'error'" class="flex items-center gap-3 px-4 py-4 text-sm">
      <UIcon name="i-lucide-cloud-off" class="size-4 text-error" />
      <span class="flex-1 text-muted">Couldn't load this list. Check your connection, then try again.</span>
      <UButton label="Try again" icon="i-lucide-rotate-cw" size="xs" color="neutral" variant="outline" />
    </div>
    <div v-else-if="!rows.length" class="flex items-center gap-2 px-4 py-4 text-sm text-dimmed">
      <UIcon name="i-lucide-check" class="size-4" /> <span class="flex-1">{{ empty }}</span>
      <UButton
        v-if="emptyAction"
        :label="emptyAction"
        size="xs"
        color="neutral"
        variant="outline"
        trailing-icon="i-lucide-arrow-right"
      />
    </div>
    <p v-else-if="collapsed" class="px-4 py-2.5 text-sm text-muted">
      {{ rows[0]!.title }}<template v-if="rows.length > 1"> and {{ rows.length - 1 }} more</template>
    </p>
    <ul v-else class="divide-y divide-default">
      <li
        v-for="row in limit ? rows.slice(0, limit) : rows"
        :key="row.ref + row.title"
        class="relative flex items-center gap-3 px-4 py-2 transition-colors hover:bg-muted focus-within:bg-muted"
      >
        <span v-if="row.urgent" class="absolute inset-y-1.5 left-0 w-0.5 rounded-r bg-error" aria-hidden="true" />
        <button type="button" class="flex min-w-0 flex-1 items-center gap-3 text-left outline-none">
          <!-- Kind is told by icon and label; colour is kept for status (pages are the only red ones). -->
          <span
            class="grid size-8 shrink-0 place-items-center rounded-lg"
            :class="row.kind === 'page' ? 'bg-error/10 text-error' : 'bg-elevated text-muted'"
          >
            <UIcon :name="kindMeta[row.kind].icon" class="size-4" :aria-label="kindMeta[row.kind].label" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="flex items-center gap-1.5">
              <UIcon v-if="row.urgent" name="i-lucide-flame" class="size-3.5 shrink-0 text-error" aria-label="Urgent" />
              <span class="truncate text-sm font-medium text-highlighted">{{ row.title }}</span>
              <span
                v-if="row.unread"
                class="shrink-0 rounded-full bg-primary px-1.5 text-[11px] leading-4 font-medium text-inverted tabular-nums"
                :aria-label="`${row.unread} unread`"
                >{{ row.unread }}</span
              >
            </span>
            <span class="flex items-center gap-1.5 text-xs text-muted">
              <span class="font-mono text-dimmed">{{ row.ref }}</span><span aria-hidden="true">·</span
              ><span class="truncate">{{ row.meta }}</span>
            </span>
          </span>
        </button>
        <span
          v-if="row.status"
          class="status-pill hidden sm:inline-flex"
          :class="row.status === 'Open' ? 'bg-info/10 text-info' : 'bg-warning/10 text-warning'"
          >{{ row.status }}</span
        >
        <UButton
          v-if="take"
          label="Take"
          icon="i-lucide-hand"
          size="xs"
          color="neutral"
          variant="outline"
          class="max-sm:min-h-11"
        />
        <span class="hidden w-10 shrink-0 text-right text-xs text-dimmed tabular-nums sm:block">{{ row.at }}</span>
      </li>
    </ul>
    <button
      v-if="!collapsed && state !== 'loading' && limit && rows.length > limit"
      type="button"
      class="flex min-h-11 w-full items-center justify-center gap-1 border-t border-default text-sm text-muted hover:text-highlighted"
    >
      Show all {{ rows.length }} <UIcon name="i-lucide-chevron-down" class="size-4" />
    </button>
  </section>
</template>
