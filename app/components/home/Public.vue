<script setup lang="ts">
/**
 * The front page for visitors who aren't signed in (and guests): ways to get help, the team's typical reply time,
 * the status of monitored services and the current public issues. Signed-in people get their dashboard instead.
 */
const { data: overview, refresh: refreshOverview } = await usePublicOverview()
useLivePublicIssues(refreshOverview)
const { data: signup } = await useFetch<SignupInfo>('/api/auth/signup', { key: 'signup-info' })
const canRegister = computed(() => !!signup.value && (signup.value.firstAccount || signup.value.mode !== 'invite'))
const { data: services } = await useFetch<{ services: PublicServiceDTO[] }>('/api/public/services', { default: () => ({ services: [] }) })
/** With open public incidents, they come first and services follow; otherwise services lead. */
const incidentsFirst = computed(() => overview.value.status.open > 0)

const ways = [
  { title: 'Report an issue', text: 'Describe what went wrong and attach screenshots. No account needed.', icon: 'i-lucide-square-pen', to: '/tickets/new' },
  { title: 'Start a chat', text: 'Ask a quick question. Anyone on the team can pick it up.', icon: 'i-lucide-messages-square', action: 'chat' as const },
  { title: 'Status and known issues', text: 'See what’s being worked on before you report it again.', icon: 'i-lucide-activity', to: '/issues' },
]

useSeoMeta({
  title: 'Help',
  description: 'Report an issue, chat with the team, or check the status of known issues.',
})
</script>

<template>
  <div>
    <!-- Hero -->
    <section class="relative isolate overflow-hidden">
      <div class="hero-glow pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
      <div class="mx-auto max-w-3xl px-4 pt-16 pb-12 text-center sm:px-6 sm:pt-24">
        <p class="mx-auto inline-flex items-center gap-2 rounded-full border border-default bg-default/80 px-3 py-1 text-[13px] text-muted backdrop-blur">
          <span class="relative flex size-2">
            <span class="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-50" />
            <span class="relative inline-flex size-2 rounded-full bg-success" />
          </span>
          {{ overview.reply.text ?? 'The team replies here as soon as they can' }}
        </p>
        <h1 class="mt-6 text-[2.75rem] leading-[1.05] font-semibold tracking-[-0.035em] text-highlighted sm:text-[3.5rem]">
          How can we <span class="font-display font-normal italic tracking-normal">help</span>?
        </h1>
        <p class="mx-auto mt-4 max-w-xl text-[17px] text-pretty text-muted">Report a problem, ask the team a question, or check what we already know about.</p>
      </div>
    </section>

    <div class="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
      <!-- Ways to get help -->
      <section class="grid gap-3 sm:grid-cols-3" aria-label="Ways to get help">
        <component
          :is="way.to ? resolveComponent('NuxtLink') : 'button'"
          v-for="way in ways"
          :key="way.title"
          :to="way.to"
          :type="way.to ? undefined : 'button'"
          draggable="false"
          class="group relative grid grid-cols-[auto_1fr] gap-x-4 rounded-[10px] border border-default bg-default p-4 text-left sm:flex sm:flex-col sm:p-5 transition hover:border-accented hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"
          @click="way.action === 'chat' && openSupportChat()"
        >
          <span class="row-span-2 grid size-9 place-items-center rounded-lg border border-default bg-muted text-highlighted transition group-hover:bg-default">
            <UIcon :name="way.icon" class="size-[18px]" />
          </span>
          <span class="flex items-center gap-1.5 font-semibold sm:mt-5 tracking-[-0.01em] text-highlighted">
            {{ way.title }}
            <UIcon name="i-lucide-arrow-right" class="size-4 -translate-x-1 text-dimmed opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100" />
          </span>
          <span class="mt-1 text-sm text-muted">{{ way.text }}</span>
        </component>
      </section>

      <!-- Status -->
      <div class="mt-14 space-y-8">
        <PublicServices v-if="!incidentsFirst" :services="services.services" />

        <section class="space-y-3" aria-labelledby="status-heading">
          <div class="flex items-baseline justify-between gap-3">
            <h2 id="status-heading" class="title-section">Current status</h2>
            <NuxtLink to="/issues" class="inline-flex items-center gap-1 text-sm text-muted hover:text-highlighted">
              All issues <UIcon name="i-lucide-arrow-right" class="size-3.5" />
            </NuxtLink>
          </div>
          <PublicStatusBanner :status="overview.status" :services="services.services" />
          <ul v-if="overview.status.latest.length" class="overflow-hidden rounded-[10px] border border-default bg-default">
            <li v-for="(issue, i) in overview.status.latest" :key="issue.reference" :class="i ? 'border-t border-default' : ''">
              <NuxtLink draggable="false" :to="`/issues/${issue.reference}`" class="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted">
                <UIcon :name="statusMeta[issue.status].icon" class="size-4 shrink-0 text-dimmed" />
                <span class="min-w-0 flex-1 truncate text-sm font-medium text-highlighted">{{ issue.title }}</span>
                <span class="hidden text-xs text-dimmed sm:inline"><NuxtTime :datetime="issue.updatedAt" relative /></span>
                <TicketStatusBadge :status="issue.status" size="sm" />
              </NuxtLink>
            </li>
          </ul>
        </section>

        <PublicServices v-if="incidentsFirst" :services="services.services" />
      </div>

      <section class="mt-16 flex flex-col items-center gap-3 rounded-[10px] border border-dashed border-default px-6 py-8 text-center">
        <p class="text-sm text-muted">Have an account? Sign in to follow your tickets and get replies by email.</p>
        <div class="flex gap-2">
          <UButton to="/auth/login" color="neutral" variant="outline" label="Sign in" />
          <UButton v-if="canRegister" to="/auth/register" color="neutral" variant="ghost" label="Create an account" />
        </div>
      </section>
    </div>
  </div>
</template>
