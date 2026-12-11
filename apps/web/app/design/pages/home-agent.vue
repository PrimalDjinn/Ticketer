<script setup lang="ts">
/** PROTOTYPE: Home for a support agent or engineer (role member unless ?role= says otherwise). */
import { useDesignRole } from '../mock'
import DesignHome from '../Home.vue'

definePageMeta({ layout: false })
useSeoMeta({ title: 'Prototype: Home (agent)', robots: 'noindex' })
const route = useRoute()
const { role } = useDesignRole()
if (!route.query.role) role.value = 'member'
</script>

<template>
  <DesignHome />
</template>
