<script setup lang="ts">
/** Account page: the browsers and app sign-ins on this account, with Sign out per device and everywhere else. */
const toast = useToast()
const { clear } = useUserSession()
const { data: devices, refresh } = await useFetch<DeviceDTO[]>('/api/account/sessions', { default: () => [] })
const others = computed(() => devices.value.filter((d) => !d.current))
const busy = ref<string | null>(null)

async function signOut(device: DeviceDTO) {
  busy.value = device.id
  try {
    const result = await $fetch<{ current: boolean }>(`/api/account/sessions/${encodeURIComponent(device.id)}`, { method: 'DELETE' })
    if (result.current) {
      // The app's grant is already gone, so its own sign-out request may be refused: that signs it out too.
      await clear().catch(() => {})
      return navigateTo('/auth/login')
    }
    toast.add({ title: `Signed out ${device.label}`, color: 'success' })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not sign out that device'), color: 'error' })
  } finally {
    busy.value = null
  }
}

async function signOutOthers() {
  busy.value = 'others'
  try {
    const { count } = await $fetch<{ count: number }>('/api/account/sessions', { method: 'DELETE' })
    toast.add({ title: count ? `Signed out ${count} other device${count === 1 ? '' : 's'}` : 'No other devices were signed in', color: 'success' })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not sign out the other devices'), color: 'error' })
  } finally {
    busy.value = null
  }
}

// After the await on purpose: account.vue renders this inside its page's Suspense, so setup finishes (and this runs)
// before the parent can read the ref.
// oxlint-disable-next-line vue/no-expose-after-await
defineExpose({ refresh: async () => void (await refresh()) })
</script>

<template>
  <section id="devices" class="scroll-mt-4 space-y-4">
    <div class="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 class="font-semibold text-highlighted">Signed-in devices</h2>
        <p class="mt-1 text-sm text-muted">Browsers and apps where you're signed in. Sign out any you don't recognise, then change your password.</p>
      </div>
      <UButton v-if="others.length" size="sm" color="neutral" variant="outline" icon="i-lucide-log-out" label="Sign out everywhere else" :loading="busy === 'others'" @click="signOutOthers" />
    </div>
    <ul class="divide-y divide-default rounded-lg border border-default">
      <li v-for="device in devices" :key="device.id" class="flex items-center gap-3 px-4 py-3">
        <UIcon :name="device.kind === 'app' ? 'i-lucide-app-window' : device.mobile ? 'i-lucide-smartphone' : 'i-lucide-monitor'" class="size-5 shrink-0 text-muted" />
        <div class="min-w-0 flex-1">
          <p class="flex flex-wrap items-center gap-2 text-sm font-medium text-highlighted">
            {{ device.label }}
            <UBadge v-if="device.current" label="This device" size="sm" variant="soft" color="success" />
          </p>
          <p class="text-xs text-muted">
            <template v-if="device.current">Active now</template>
            <template v-else>Last active <NuxtTime :datetime="device.lastSeenAt" relative /></template>
            · signed in {{ formatDate(device.createdAt) }}<template v-if="device.ip"> · {{ device.ip }}</template>
          </p>
        </div>
        <UButton size="xs" color="neutral" variant="ghost" label="Sign out" :aria-label="`Sign out ${device.label}`" :loading="busy === device.id" @click="signOut(device)" />
      </li>
      <li v-if="!devices.length" class="px-4 py-3 text-sm text-muted">No devices are recorded yet.</li>
    </ul>
  </section>
</template>
