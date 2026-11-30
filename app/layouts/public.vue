<script setup lang="ts">
/** Pages anyone can open without an account (help, status, public issues). No sidebar; a slim header and footer. */
const { loggedIn, registered } = useAccess()
const route = useRoute()
const { site } = useSite()
const colorMode = useColorMode()
const signInLink = computed(() => ({ path: '/auth/login', query: { redirect: route.fullPath } }))
const nav = computed(() => [
  { label: 'Help', to: '/', active: route.path === '/' },
  { label: 'Status', to: '/issues', active: route.path.startsWith('/issues') },
])

// A toast whenever an issue is made public.
useNewPublicIssueToasts()
</script>

<template>
  <div class="flex min-h-dvh flex-col bg-default">
    <header class="sticky top-0 z-30 border-b border-default/70 bg-default/80 backdrop-blur-md">
      <div class="mx-auto flex h-14 w-full max-w-5xl items-center gap-2 px-4 sm:px-6">
        <NuxtLink to="/" class="mr-2 flex min-w-0 items-center">
          <BrandMark />
        </NuxtLink>
        <nav class="hidden items-center gap-0.5 md:flex" aria-label="Help pages">
          <NuxtLink
            v-for="item in nav"
            :key="item.to"
            :to="item.to"
            class="rounded-md px-2.5 py-1.5 text-sm transition-colors"
            :class="item.active ? 'font-medium text-highlighted' : 'text-muted hover:text-highlighted'"
            :aria-current="item.active ? 'page' : undefined"
          >
            {{ item.label }}
          </NuxtLink>
        </nav>
        <div class="ml-auto flex items-center gap-1.5">
          <IntegrationsBackLink class="hidden sm:flex" />
          <ClientOnly>
            <UButton
              :icon="colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon'"
              color="neutral"
              variant="ghost"
              size="sm"
              :aria-label="colorMode.value === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'"
              @click="colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'"
            />
          </ClientOnly>
          <UButton to="/tickets/new" color="neutral" variant="ghost" size="sm" class="hidden sm:inline-flex" label="Report an issue" />
          <UButton to="/tickets/new" icon="i-lucide-square-pen" color="neutral" variant="ghost" size="sm" class="sm:hidden" aria-label="Report an issue" />
          <UButton v-if="loggedIn && registered" to="/" size="sm" color="neutral" label="Open app" trailing-icon="i-lucide-arrow-right" />
          <UButton v-else :to="signInLink" size="sm" color="neutral" label="Sign in" />
        </div>
      </div>
    </header>

    <main class="flex-1">
      <slot />
    </main>

    <footer class="border-t border-default">
      <div class="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-8 text-[13px] text-muted sm:px-6">
        <span class="flex items-center gap-3">
          <BrandMark hide-name />
          <span>{{ site.name }}</span>
          <a v-if="site.website" :href="site.website" class="inline-flex items-center gap-1 hover:text-highlighted" rel="noopener">
            {{ site.website.replace(/^https?:\/\//, '').replace(/\/$/, '') }}
            <UIcon name="i-lucide-arrow-up-right" class="size-3" />
          </a>
        </span>
        <nav class="flex items-center gap-5" aria-label="Footer">
          <NuxtLink to="/" class="hover:text-highlighted">Help</NuxtLink>
          <NuxtLink to="/issues" class="hover:text-highlighted">Status and issues</NuxtLink>
          <NuxtLink to="/tickets/new" class="hover:text-highlighted">Report an issue</NuxtLink>
        </nav>
      </div>
    </footer>

    <ClientOnly>
      <ChatWidget />
    </ClientOnly>
  </div>
</template>
