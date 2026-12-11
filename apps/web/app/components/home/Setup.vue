<script setup lang="ts">
/**
 * An admin's first setup on Home. `lead`: the checklist, when there's nothing else to do yet (a first run). Otherwise
 * one line below the work, with the next step. **Hide** asks Home to hide it (Home keeps that in a cookie, so the
 * server renders the same thing, and offers **Show setup** while it's hidden and incomplete).
 */
const props = defineProps<{ steps: SetupStep[]; lead: boolean }>()
const emit = defineEmits<{ hide: [] }>()
const done = computed(() => props.steps.filter((s) => s.done).length)
const next = computed(() => props.steps.find((s) => !s.done && !s.optional) ?? props.steps.find((s) => !s.done) ?? null)
const { site } = useSite()
</script>

<template>
  <section
    v-if="lead"
    class="rounded-[10px] border border-default bg-default p-4"
    aria-labelledby="setup-title"
    data-setup="lead"
  >
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 id="setup-title" class="text-sm font-semibold text-highlighted">Set up {{ site.name }}</h2>
        <p class="text-xs text-muted tabular-nums">{{ done }} of {{ steps.length }} done. Optional steps can wait.</p>
      </div>
      <UButton label="Hide" color="neutral" variant="ghost" size="sm" class="max-sm:min-h-11" @click="emit('hide')" />
    </div>
    <ul class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      <li v-for="s in steps" :key="s.key">
        <NuxtLink
          :to="s.to"
          class="flex h-full items-start gap-3 rounded-lg px-3 py-2.5 outline-none hover:bg-elevated focus-visible:bg-elevated"
          :class="s.done ? '' : 'bg-elevated/50'"
        >
          <UIcon
            :name="s.done ? 'i-lucide-circle-check' : 'i-lucide-circle'"
            class="mt-0.5 size-4 shrink-0"
            :class="s.done ? 'text-success' : 'text-dimmed'"
          />
          <span class="min-w-0">
            <span class="block text-sm font-medium" :class="s.done ? 'text-muted line-through' : 'text-highlighted'">
              {{ s.label }}
              <span class="sr-only">{{ s.done ? '(done)' : '' }}</span>
            </span>
            <span class="block text-xs text-muted">
              {{ s.description }}<template v-if="s.optional && !s.done"> Optional.</template>
            </span>
          </span>
        </NuxtLink>
      </li>
    </ul>
  </section>
  <div
    v-else
    class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] border border-dashed border-default px-4 py-2.5 text-sm"
    data-setup="row"
  >
    <UIcon name="i-lucide-list-checks" class="size-4 text-muted" />
    <span class="text-highlighted tabular-nums">Setup: {{ done }} of {{ steps.length }} done</span>
    <template v-if="next">
      <span class="text-muted">Next: {{ next.label.toLowerCase() }}</span>
      <UButton
        :to="next.to"
        :label="next.label"
        size="xs"
        color="neutral"
        variant="outline"
        trailing-icon="i-lucide-arrow-right"
        class="max-sm:min-h-11"
      />
    </template>
    <UButton
      label="Hide"
      size="xs"
      color="neutral"
      variant="ghost"
      class="ml-auto max-sm:min-h-11"
      @click="emit('hide')"
    />
  </div>
</template>
