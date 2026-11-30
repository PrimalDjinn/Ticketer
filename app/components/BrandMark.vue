<script setup lang="ts">
/** The organisation's logo (or the default mark) and name, from Settings → Branding. */
withDefaults(defineProps<{ size?: 'md' | 'lg'; hideName?: boolean }>(), { size: 'md', hideName: false })
const { site } = useSite()
</script>

<template>
  <span class="flex min-w-0 items-center gap-2">
    <img v-if="site.logoUrl" :src="site.logoUrl" alt="" class="shrink-0 object-contain" :class="size === 'lg' ? 'h-9 max-w-40' : 'h-7 max-w-32'" />
    <span
      v-else
      class="grid shrink-0 place-items-center rounded-[7px] bg-inverted text-inverted shadow-[inset_0_-1px_0_rgb(255_255_255/0.12)]"
      :class="size === 'lg' ? 'size-9' : 'size-7'"
    >
      <UIcon name="i-lucide-ticket-check" :class="size === 'lg' ? 'size-5' : 'size-4'" />
    </span>
    <span v-if="!hideName" class="truncate font-semibold tracking-[-0.02em] text-highlighted" :class="size === 'lg' ? 'text-xl' : 'text-[15px]'">{{ site.name }}</span>
  </span>
</template>
