<script setup lang="ts">
/**
 * A person's profile picture, or their initials when they have none (or it fails to load). Takes anything with a
 * `name` and an optional `avatarUrl`: a PublicUser, a follower, or a comment's author.
 */
const props = defineProps<{
  user: { name: string; avatarUrl?: string | null } | null | undefined
  size?: '3xs' | '2xs' | 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl'
}>()
const name = computed(() => props.user?.name || '?')
</script>

<template>
  <UAvatar :src="user?.avatarUrl ?? undefined" :alt="name" :text="initials(name)" :size="size ?? 'sm'" loading="lazy" />
</template>
