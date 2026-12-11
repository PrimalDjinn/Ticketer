<script setup lang="ts">
/** PROTOTYPE index: links to each prototype. Only registered in development or with TENZI_DESIGN=1. */
definePageMeta({ layout: false })
useSeoMeta({ title: 'Prototypes', robots: 'noindex' })
const links = [
  {
    to: '/_design/home-agent',
    title: 'Home: agent',
    text: 'v2: one page alert, Needs you beside Unassigned chats and tickets, Coming up.',
  },
  {
    to: '/_design/home-admin',
    title: 'Home: admin',
    text: 'v2: plus a one-line setup row; try ?state=empty for the first-run Home.',
  },
  {
    to: '/_design/settings',
    title: 'Settings index',
    text: 'v2: Needs attention vs Optional, search with aliases, Plan & usage first.',
  },
  {
    to: '/_design/tickets',
    title: 'Tickets: list and detail',
    text: 'v1 split view. Deferred by the review (decisions.md, #6): the full-page table and detail stay.',
  },
]
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-6 p-8">
    <div>
      <p class="text-xs font-medium tracking-wide text-warning uppercase">
        Prototype · mock data · not in production builds
      </p>
      <h1 class="mt-1 text-2xl font-semibold text-highlighted">Tenzi UX overhaul</h1>
      <p class="text-muted">
        See design/ux/proposal.md. Each page has a role switcher in the top bar (Admin, Member, Viewer, External).
      </p>
    </div>
    <ul class="grid gap-3 sm:grid-cols-2">
      <li v-for="l in links" :key="l.to">
        <NuxtLink :to="l.to" class="block rounded-lg border border-default p-4 hover:bg-elevated/50">
          <p class="font-medium text-highlighted">{{ l.title }}</p>
          <p class="text-sm text-muted">{{ l.text }}</p>
        </NuxtLink>
      </li>
    </ul>
  </div>
</template>
