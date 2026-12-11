<script setup lang="ts">
// Visitors who aren't signed in (and guest sessions) get the public help page; everyone else their dashboard.
definePageMeta({
  middleware: [
    () => {
      const { loggedIn, user } = useUserSession()
      if (!loggedIn.value || user.value?.isGuest) setPageLayout('public')
    },
  ],
})
const { internal, registered, user } = useAccess()
useSeoMeta({ title: () => (!registered.value ? undefined : 'Home') })
</script>

<template>
  <HomePublic v-if="!registered" />
  <HomeTeam v-else-if="internal" :key="`${user?.id}:${user?.role}`" />
  <HomeCustomer v-else />
</template>
