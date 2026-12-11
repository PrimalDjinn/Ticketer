<script setup lang="ts">
/** PROTOTYPE: Home for an admin (role admin unless ?role= says otherwise). */
import { useDesignRole } from '../mock'
import DesignHome from '../Home.vue'

definePageMeta({ layout: false })
useSeoMeta({ title: 'Prototype: Home (admin)', robots: 'noindex' })
const route = useRoute()
const { role } = useDesignRole()
if (!route.query.role) role.value = 'admin'
</script>

<template>
  <DesignHome />
</template>
