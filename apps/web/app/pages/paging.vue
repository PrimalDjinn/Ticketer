<script setup lang="ts">
/**
 * Paging (the team): pages that aren't resolved yet, or all of them, to acknowledge and resolve, and where alerts go
 * (#channels, read-only). `?page=<id>` opens one page's timeline: links in pages' messages point here. Admins change
 * the settings in Settings > Paging settings and Settings > Alert channels. See docs/use/paging.md.
 */
definePageMeta({ middleware: ['auth', 'internal'] })
useSeoMeta({ title: 'Paging' })
const { admin } = useAccess()
useScrollToHash()
</script>

<template>
  <UDashboardPanel id="paging">
    <template #header>
      <AppNavbar title="Paging">
        <template #right>
          <UButton
            to="/account#paging"
            icon="i-lucide-user-cog"
            label="Personal paging"
            color="neutral"
            variant="ghost"
            :ui="{ label: 'hidden md:inline' }"
            aria-label="Personal paging"
            class="max-sm:size-11 max-sm:justify-center"
          />
          <UButton
            v-if="admin"
            to="/settings/paging"
            icon="i-lucide-settings-2"
            label="Paging settings"
            color="neutral"
            variant="outline"
            :ui="{ label: 'hidden md:inline' }"
            aria-label="Paging settings"
            class="max-sm:size-11 max-sm:justify-center"
          />
        </template>
      </AppNavbar>
    </template>

    <template #body>
      <div class="mx-auto w-full max-w-5xl space-y-10">
        <PagingPageList />

        <section id="channels" class="scroll-mt-4 space-y-3" aria-labelledby="channels-heading">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 id="channels-heading" class="font-semibold text-highlighted">Where alerts go</h2>
            <UButton
              v-if="admin"
              to="/settings/alert-channels"
              label="Change alert channels"
              color="neutral"
              variant="outline"
              size="sm"
              trailing-icon="i-lucide-arrow-right"
              class="max-sm:min-h-11"
            />
          </div>
          <AlertChannels />
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>
