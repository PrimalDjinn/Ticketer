<script setup lang="ts">
/** Your account: your profile, notifications, paging (the team), two-factor sign-in and passkeys, devices, password, and deleting your account and data. */
definePageMeta({ middleware: 'auth' })
useSeoMeta({ title: 'Account' })

const toast = useToast()
const { clear } = useUserSession()
const { data, refresh } = await useFetch<AccountDTO & { emailChange: { blocker: string | null } }>('/api/account')

// Links and the command palette open sections by anchor (/account#paging, #security, #devices…); no anchor is the top.
const { scroll } = useScrollToHash('profile')

// The section index: a side list on wide screens, a menu at the top on phones. Each entry is an anchor, so links
// (Account › Paging in docs and messages) and the account menu land on the same places.
const route = useRoute()
// The anchor never reaches the server, so the first render (and hydration) is for Profile; the real one follows after
// mounting. Read straight away, the icon would keep the server's (hydration doesn't fix attributes).
const hash = ref('')
onMounted(() => (hash.value = route.hash))
watch(
  () => route.hash,
  (h) => (hash.value = h),
)
const sections = computed(() =>
  [
    { id: 'profile', label: 'Profile', icon: 'i-lucide-user' },
    { id: 'notifications', label: 'Notifications', icon: 'i-lucide-bell' },
    ...(data.value?.user.isInternal ? [{ id: 'paging', label: 'Paging', icon: 'i-lucide-siren' }] : []),
    { id: 'security', label: 'Two-factor sign-in', icon: 'i-lucide-shield' },
    { id: 'devices', label: 'Signed-in devices', icon: 'i-lucide-monitor-smartphone' },
    ...(data.value?.user.isInternal ? [{ id: 'tokens', label: 'Access tokens', icon: 'i-lucide-key' }] : []),
    { id: 'password', label: 'Password', icon: 'i-lucide-lock' },
    { id: 'delete', label: 'Delete account', icon: 'i-lucide-user-x' },
  ].map((x) => ({ ...x, to: `#${x.id}`, active: (hash.value.slice(1) || 'profile') === x.id })),
)
const current = computed(() => sections.value.find((x) => x.active) ?? sections.value[0]!)
function jumpTo(id: string) {
  if (route.hash === `#${id}`) scroll()
  else navigateTo({ hash: `#${id}` })
}

const confirmOpen = ref(false)
const deleteTickets = ref(false)
const password = ref('')
const confirmText = ref('')
const deleting = ref(false)
const error = ref('')

const confirmTarget = computed(() => data.value?.user.email ?? data.value?.user.username ?? '')
const canConfirm = computed(() =>
  data.value?.hasPassword ? password.value.length > 0 : confirmText.value.trim().toLowerCase() === confirmTarget.value.toLowerCase(),
)

watch(confirmOpen, (open) => {
  if (!open) return
  password.value = ''
  confirmText.value = ''
  deleteTickets.value = false
  error.value = ''
})

/** Plain-language list of what goes, built from the preview counts. */
const removed = computed(() => {
  const d = data.value?.deletion
  if (!d) return []
  const list = ['Your profile, sign-in details and notifications']
  if (d.conversations) list.push(`${d.conversations} chat${d.conversations === 1 ? '' : 's'} with support and the files in them`)
  if (d.directChats) list.push(`${d.directChats} direct message thread${d.directChats === 1 ? '' : 's'} (for both people)`)
  return list
})

// Notifications: email copies and push to this browser
interface NotificationSettings {
  email: boolean
  emailIsDefault: boolean
  mailConfigured: boolean
  browsers: { id: number; userAgent: string | null; createdAt: string | number; lastSentAt: string | number | null }[]
  taskReminders: { on: boolean; schedule: string | null } | null
}
const { data: notif, refresh: refreshNotif } = await useFetch<NotificationSettings>('/api/account/notifications', { deep: true })
const push = usePush()
onMounted(() => push.refresh().catch(() => {}))
async function setEmail(value: boolean) {
  if (!notif.value) return
  notif.value.email = value
  try {
    await $fetch('/api/account/notifications', { method: 'PUT', body: { email: value } })
    notif.value.emailIsDefault = false
  } catch (e) {
    notif.value.email = !value
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
async function setTaskReminders(value: boolean) {
  const reminders = notif.value?.taskReminders
  if (!reminders) return
  reminders.on = value
  try {
    await $fetch('/api/account/notifications', { method: 'PUT', body: { taskReminders: value } })
  } catch (e) {
    reminders.on = !value
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
async function setPush(value: boolean) {
  try {
    if (value) {
      if (!(await push.enable())) {
        toast.add({ title: 'Notifications are blocked for this site', description: 'Allow them in the browser’s site settings, then try again.', color: 'warning' })
      }
    } else {
      await push.disable()
    }
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not change push notifications'), color: 'error' })
  }
  await refreshNotif()
}
const testing = ref(false)
async function testPush() {
  testing.value = true
  try {
    const result = await $fetch<{ sent: number; failed: number }>('/api/push/test', { method: 'POST' })
    toast.add({
      title: result.sent ? `Sent to ${result.sent} browser${result.sent === 1 ? '' : 's'}` : 'Nothing was delivered',
      description: result.sent ? 'It shows when no Tenzi tab is in front of you.' : 'The push service refused the message; turn push off and on again.',
      color: result.sent ? 'success' : 'warning',
    })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    testing.value = false
  }
}
function browserName(userAgent: string | null) {
  return userAgent ? deviceLabel(userAgent) : 'A browser'
}

// Change password
const pw = reactive({ current: '', next: '', confirm: '' })
const pwSaving = ref(false)
const devices = ref<{ refresh: () => Promise<void> }>()
const pwError = ref('')
const pwReady = computed(() => !!pw.current && pw.next.length >= 8 && pw.next === pw.confirm)
async function changePassword() {
  pwSaving.value = true
  pwError.value = ''
  try {
    const { signedOut } = await $fetch<{ signedOut: number }>('/api/account/password', { method: 'PUT', body: { current: pw.current, password: pw.next } })
    Object.assign(pw, { current: '', next: '', confirm: '' })
    toast.add({ title: 'Password changed', description: signedOut ? `Your other ${signedOut === 1 ? 'device was' : `${signedOut} devices were`} signed out.` : undefined, color: 'success' })
    devices.value?.refresh()
  } catch (e) {
    pwError.value = errorMessage(e, 'Could not change the password')
  } finally {
    pwSaving.value = false
  }
}

async function remove() {
  deleting.value = true
  error.value = ''
  try {
    await $fetch('/api/account', {
      method: 'DELETE',
      body: {
        tickets: deleteTickets.value ? 'delete-private' : 'keep',
        ...(data.value?.hasPassword ? { password: password.value } : { confirm: confirmText.value }),
      },
    })
    confirmOpen.value = false
    await clear()
    toast.add({ title: 'Your account was deleted', description: 'Thanks for using Tenzi.', color: 'success' })
    await navigateTo('/issues')
  } catch (e) {
    error.value = errorMessage(e, 'Could not delete the account')
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <UDashboardPanel id="account">
    <template #header>
      <AppNavbar title="Account" />
      <!-- Phones and tablets: the section menu stays in the header, so it's there wherever you've scrolled to. -->
      <UDashboardToolbar v-if="data" class="lg:hidden">
        <USelect
          :model-value="current.id"
          :items="sections.map((x) => ({ label: x.label, value: x.id, icon: x.icon }))"
          :icon="current.icon"
          class="my-1.5 w-full max-sm:min-h-11 sm:w-72"
          aria-label="Go to a section"
          @update:model-value="(id) => jumpTo(String(id))"
        />
      </UDashboardToolbar>
    </template>
    <template #body>
      <div v-if="data" class="mx-auto flex w-full max-w-4xl gap-10">
        <nav class="sticky top-0 hidden w-48 shrink-0 self-start lg:block" aria-label="Account sections">
          <UNavigationMenu :items="sections" orientation="vertical" highlight />
        </nav>
        <div class="min-w-0 max-w-2xl flex-1 space-y-10">
        <AccountProfile :account="data" @changed="refresh" />

        <section v-if="notif" id="notifications" class="scroll-mt-4 space-y-4">
          <div>
            <h2 class="font-semibold text-highlighted">Notifications</h2>
            <p class="mt-1 text-sm text-muted">You always see notifications in the app. Push reaches this device when Tenzi isn't in front of you; email copies go to your inbox either way.</p>
          </div>
          <div class="divide-y divide-default rounded-lg border border-default">
            <div class="flex items-start justify-between gap-4 px-4 py-3">
              <div>
                <p class="text-sm font-medium text-highlighted">Push notifications on this device</p>
                <p class="text-sm text-muted">
                  <template v-if="!push.checked.value">Checking…</template>
                  <template v-else-if="!push.supported.value">This browser doesn't support push notifications. On iPhone and iPad, add Tenzi to the Home Screen first.</template>
                  <template v-else-if="push.permission.value === 'denied'">Blocked in this browser. Allow notifications for this site in the browser's settings.</template>
                  <template v-else>Pops up on this device even when every Tenzi tab is closed.</template>
                </p>
                <p v-if="notif.browsers.length" class="mt-1 text-xs text-dimmed">
                  On for: {{ notif.browsers.map((b) => browserName(b.userAgent)).join(', ') }}
                  <UButton v-if="push.subscribed.value" size="xs" variant="link" color="neutral" label="Send a test" :loading="testing" class="ml-1 p-0" @click="testPush" />
                </p>
              </div>
              <USwitch
                :model-value="push.subscribed.value"
                :loading="push.busy.value"
                :disabled="!push.supported.value || push.permission.value === 'denied'"
                aria-label="Push notifications on this device"
                @update:model-value="setPush"
              />
            </div>
            <div class="flex items-start justify-between gap-4 px-4 py-3">
              <div>
                <p class="text-sm font-medium text-highlighted">Email me notifications</p>
                <p class="text-sm text-muted">
                  A copy goes to {{ data.user.email }}, at most one per item every 10 minutes.
                  <template v-if="notif.emailIsDefault">{{ notif.email ? 'On by default for people outside the team.' : 'Off by default for the team.' }}</template>
                </p>
                <p v-if="!notif.mailConfigured" class="mt-1 text-xs text-warning">Email isn't set up on this site yet, so nothing is sent for now.</p>
              </div>
              <USwitch :model-value="notif.email" aria-label="Email me notifications" @update:model-value="setEmail" />
            </div>
            <div v-if="notif.taskReminders" class="flex items-start justify-between gap-4 px-4 py-3">
              <div>
                <p class="text-sm font-medium text-highlighted">Remind me about due tasks</p>
                <p class="text-sm text-muted">
                  The day before and on the day a task assigned to you is due (or one you follow that nobody is assigned to).
                  <template v-if="notif.taskReminders.schedule">Sent at {{ notif.taskReminders.schedule }}.</template>
                </p>
                <p v-if="!notif.taskReminders.schedule" class="mt-1 text-xs text-warning">An admin has turned reminders off for this site.</p>
              </div>
              <USwitch :model-value="notif.taskReminders.on" aria-label="Remind me about due tasks" @update:model-value="setTaskReminders" />
            </div>
          </div>
        </section>

        <AccountPaging v-if="data.user.isInternal" />

        <AccountSecurity />

        <AccountDevices ref="devices" />

        <AccountAccessTokens v-if="data.user.isInternal" />

        <section id="password" class="scroll-mt-4 space-y-4">
          <div>
            <h2 class="font-semibold text-highlighted">Password</h2>
            <p v-if="!data.hasPassword" class="mt-1 text-sm text-muted">You sign in without a password here (single sign-on or a link from another app).</p>
            <p v-else class="mt-1 text-sm text-muted">Changing it signs you out on your other devices.</p>
          </div>
          <form v-if="data.hasPassword" class="space-y-4" @submit.prevent="changePassword">
            <UFormField label="Current password">
              <UInput v-model="pw.current" type="password" autocomplete="current-password" class="w-full sm:w-80" />
            </UFormField>
            <UFormField label="New password" help="At least 8 characters.">
              <UInput v-model="pw.next" type="password" autocomplete="new-password" class="w-full sm:w-80" />
            </UFormField>
            <UFormField label="Confirm new password" :error="pw.confirm && pw.confirm !== pw.next ? 'Passwords do not match' : undefined">
              <UInput v-model="pw.confirm" type="password" autocomplete="new-password" class="w-full sm:w-80" />
            </UFormField>
            <UAlert v-if="pwError" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="pwError" class="sm:w-fit" />
            <UButton type="submit" label="Change password" :loading="pwSaving" :disabled="!pwReady" />
          </form>
        </section>

        <section id="delete" class="scroll-mt-4 space-y-4 rounded-lg border border-error/40 p-4">
          <div>
            <h2 class="font-semibold text-highlighted">Delete account</h2>
            <p class="mt-1 text-sm text-muted">Permanently removes your account and the data that is only about you. This can't be undone.</p>
          </div>
          <UAlert v-if="data.deletion.blocker" color="warning" variant="subtle" icon="i-lucide-shield-alert" :title="data.deletion.blocker" />
          <UButton v-else color="error" variant="soft" icon="i-lucide-user-x" label="Delete my account…" @click="confirmOpen = true" />
        </section>
        </div>
      </div>

      <UModal v-model:open="confirmOpen" title="Delete your account?" description="This permanently deletes your account. It can't be undone.">
        <template #body>
          <div v-if="data" class="space-y-5 text-sm">
            <div>
              <p class="font-medium text-highlighted">Deleted</p>
              <ul class="mt-1.5 list-disc space-y-1 pl-5 text-muted">
                <li v-for="item in removed" :key="item">{{ item }}</li>
              </ul>
            </div>
            <div>
              <p class="font-medium text-highlighted">Kept, without your name</p>
              <p class="mt-1.5 text-muted">
                Tickets you opened and replies you wrote stay for the team's records and show "Deleted user" as the author.
              </p>
            </div>
            <UCheckbox
              v-if="data.deletion.privateTickets"
              v-model="deleteTickets"
              :label="`Also delete the ${data.deletion.privateTickets} private ticket${data.deletion.privateTickets === 1 ? '' : 's'} I opened`"
              :description="`Their replies and files go too, and your replies elsewhere are blanked.${data.deletion.publicTickets ? ` Public issues you reported (${data.deletion.publicTickets}) stay, without your name.` : ''}`"
            />
            <UFormField v-if="data.hasPassword" label="Your password" required>
              <UInput v-model="password" type="password" autocomplete="current-password" class="w-full" autofocus @keydown.enter="canConfirm && remove()" />
            </UFormField>
            <UFormField v-else :label="`Type ${confirmTarget} to confirm`" required>
              <UInput v-model="confirmText" autocomplete="off" class="w-full" autofocus @keydown.enter="canConfirm && remove()" />
            </UFormField>
            <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="error" />
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="confirmOpen = false" />
            <UButton label="Delete account" color="error" icon="i-lucide-trash-2" :loading="deleting" :disabled="!canConfirm" @click="remove" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
