<script setup lang="ts">
/** Settings > Alert channels (admins): where monitor alerts and urgent-ticket pages go. See docs/admin/monitoring.md. */
definePageMeta({ middleware: ['auth', 'admin'] })
useSeoMeta({ title: 'Alert channels · Settings' })
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-lg font-semibold text-highlighted">Alert channels</h1>
      <p class="text-sm text-muted">
        Shared places such as a Slack channel or an on-call email list. Each monitor picks its channels in
        <ULink to="/monitoring" class="text-primary">Monitoring</ULink>; people's own pages are set up under
        <ULink to="/account#paging" class="text-primary">Account › Paging</ULink>.
      </p>
    </div>
    <AlertChannels editable />
  </div>
</template>
