<script setup lang="ts">
import { useDebounceFn } from '@vueuse/core'

/** Account page: profile picture, display name, username, email (confirmed by link) and time zone. */
const props = defineProps<{ account: AccountDTO & { emailChange: { blocker: string | null } } }>()
const emit = defineEmits<{ changed: [] }>()

const toast = useToast()
const { fetch: refreshSession } = useUserSession()

// --- Profile picture -------------------------------------------------------------------------------------------
const fileInput = ref<HTMLInputElement>()
const uploading = ref(false)
async function upload(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!(AVATAR_TYPES as readonly string[]).includes(file.type)) return toast.add({ title: 'Use a PNG, JPEG or WebP picture', color: 'error' })
  if (file.size > AVATAR_MAX_BYTES) return toast.add({ title: 'Use a picture of at most 2 MB', color: 'error' })
  uploading.value = true
  try {
    const form = new FormData()
    form.set('file', file)
    await $fetch('/api/account/avatar', { method: 'PUT', body: form })
    await refreshSession()
    emit('changed')
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not upload the picture'), color: 'error' })
  } finally {
    uploading.value = false
  }
}
async function removePicture() {
  uploading.value = true
  try {
    await $fetch('/api/account/avatar', { method: 'DELETE' })
    await refreshSession()
    emit('changed')
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not remove the picture'), color: 'error' })
  } finally {
    uploading.value = false
  }
}

// --- Names and time zone ---------------------------------------------------------------------------------------
const browserZone = import.meta.client ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC'
const form = reactive({ displayName: '', username: '', timeZone: '' })
function reset() {
  form.displayName = props.account.displayName ?? ''
  form.username = props.account.user.username ?? ''
  form.timeZone = props.account.timeZone ?? ''
}
watch(() => props.account, reset, { immediate: true })

const displayNameError = computed(() => {
  const cleaned = cleanDisplayName(form.displayName)
  return cleaned ? displayNameProblem(cleaned) : null
})
const usernameChanged = computed(() => form.username.trim() !== (props.account.user.username ?? ''))
const usernameAvailable = ref<boolean | null>(null)
const checkUsername = useDebounceFn(async (name: string) => {
  if (!USERNAME_PATTERN.test(name)) return
  const { available } = await $fetch<{ available: boolean }>('/api/auth/name-available', { query: { name } }).catch(() => ({ available: true }))
  if (form.username.trim() === name) usernameAvailable.value = available
}, 300)
watch(
  () => form.username,
  (name) => {
    usernameAvailable.value = null
    if (usernameChanged.value) checkUsername(name.trim())
  },
)
const usernameError = computed(() => {
  if (!usernameChanged.value) return null
  if (!USERNAME_PATTERN.test(form.username.trim())) return USERNAME_HINT
  if (usernameAvailable.value === false) return 'That username is taken'
  return null
})

const zones = computed(() => {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] }
  const list = intl.supportedValuesOf?.('timeZone') ?? []
  const all = [...new Set(['UTC', ...list, ...(props.account.timeZone ? [props.account.timeZone] : [])])]
  return [{ label: `Same as this browser (${browserZone})`, value: '' }, ...all.map((z) => ({ label: z.replace(/_/g, ' '), value: z }))]
})

const dirty = computed(
  () =>
    (cleanDisplayName(form.displayName) ?? '') !== (props.account.displayName ?? '') ||
    usernameChanged.value ||
    form.timeZone !== (props.account.timeZone ?? ''),
)
const saving = ref(false)
async function save() {
  if (!dirty.value || displayNameError.value || usernameError.value) return
  saving.value = true
  try {
    await $fetch('/api/account', {
      method: 'PATCH',
      body: {
        displayName: cleanDisplayName(form.displayName),
        ...(usernameChanged.value && { username: form.username.trim() }),
        timeZone: form.timeZone || null,
      },
    })
    await refreshSession()
    toast.add({ title: 'Profile saved', color: 'success' })
    emit('changed')
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not save the profile'), color: 'error' })
  } finally {
    saving.value = false
  }
}

// --- Email -----------------------------------------------------------------------------------------------------
const emailOpen = ref(false)
const email = reactive({ next: '', password: '' })
const emailSaving = ref(false)
const emailError = ref('')
watch(emailOpen, (open) => {
  if (!open) return
  Object.assign(email, { next: '', password: '' })
  emailError.value = ''
})
async function requestEmail() {
  emailSaving.value = true
  emailError.value = ''
  try {
    const result = await $fetch<{ pendingEmail: string; sent: boolean }>('/api/account/email', { method: 'POST', body: { email: email.next, password: email.password } })
    emailOpen.value = false
    toast.add({
      title: `Check ${result.pendingEmail}`,
      description: result.sent ? 'Open the link we sent there to finish the change.' : 'Email isn’t set up on this site, so the link was only written to the server log.',
      color: result.sent ? 'success' : 'warning',
    })
    emit('changed')
  } catch (e) {
    emailError.value = errorMessage(e, 'Could not start the change')
  } finally {
    emailSaving.value = false
  }
}
async function cancelEmail() {
  try {
    await $fetch('/api/account/email', { method: 'DELETE' })
    emit('changed')
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
</script>

<template>
  <section id="profile" class="scroll-mt-4 space-y-6">
    <h1 class="text-lg font-semibold text-highlighted">Your profile</h1>

    <div class="flex items-center gap-4">
      <UserAvatar :user="account.user" size="3xl" />
      <div class="space-y-1.5">
        <div class="flex flex-wrap gap-2">
          <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-upload" :label="account.user.avatarUrl ? 'Change picture' : 'Upload picture'" :loading="uploading" @click="fileInput?.click()" />
          <UButton v-if="account.user.avatarUrl" size="sm" color="neutral" variant="ghost" label="Remove" :disabled="uploading" @click="removePicture" />
        </div>
        <p class="text-xs text-muted">PNG, JPEG or WebP, up to 2 MB. Shown wherever your name appears.</p>
        <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" @change="upload" />
      </div>
    </div>

    <form class="space-y-4" @submit.prevent="save">
      <UFormField label="Display name" :error="displayNameError ?? undefined" :help="`What people see. Leave it empty to show your username, ${account.user.username}.`">
        <UInput v-model="form.displayName" :placeholder="account.user.username ?? ''" maxlength="60" autocomplete="name" class="w-full sm:w-80" />
      </UFormField>
      <UFormField label="Username" :error="usernameError ?? undefined" help="Your @handle for mentions. 3-30 letters, numbers or underscores.">
        <UInput v-model="form.username" autocomplete="username" class="w-full sm:w-80">
          <template #leading><span class="text-sm text-muted">@</span></template>
        </UInput>
      </UFormField>
      <UFormField label="Time zone" help="Used for dates and due times.">
        <USelectMenu v-model="form.timeZone" :items="zones" value-key="value" :search-input="{ placeholder: 'Find a time zone…' }" class="w-full sm:w-80" />
      </UFormField>
      <div class="flex gap-2">
        <UButton type="submit" label="Save profile" :loading="saving" :disabled="!dirty || !!displayNameError || !!usernameError" />
        <UButton v-if="dirty" color="neutral" variant="ghost" label="Undo" @click="reset" />
      </div>
    </form>

    <dl class="divide-y divide-default rounded-lg border border-default text-sm">
      <div class="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
        <dt class="w-28 shrink-0 text-muted">Email</dt>
        <dd class="min-w-0 flex-1 space-y-1">
          <p class="truncate text-highlighted">{{ account.user.email }}</p>
          <p v-if="account.pendingEmail" class="text-xs text-warning">
            Waiting for you to confirm {{ account.pendingEmail }}: open the link we sent there.
            <UButton size="xs" variant="link" color="neutral" label="Cancel change" class="p-0" @click="cancelEmail" />
          </p>
          <p v-if="account.emailChange.blocker" class="text-xs text-muted">{{ account.emailChange.blocker }}</p>
        </dd>
        <UButton v-if="!account.emailChange.blocker" size="xs" color="neutral" variant="outline" label="Change email" @click="emailOpen = true" />
      </div>
      <div class="flex gap-4 px-4 py-3">
        <dt class="w-28 shrink-0 text-muted">Role</dt>
        <dd class="text-highlighted">
          {{ roleMeta[account.user.role].label }}
          <span class="text-muted"> — {{ roleMeta[account.user.role].description }}</span>
        </dd>
      </div>
      <div class="flex gap-4 px-4 py-3">
        <dt class="w-28 shrink-0 text-muted">Member since</dt>
        <dd class="text-highlighted">{{ formatDate(account.createdAt) }}</dd>
      </div>
    </dl>

    <UModal v-model:open="emailOpen" title="Change your email address" description="We send a link to the new address. Your email changes when you open it; until then, nothing changes.">
      <template #body>
        <form id="email-change" class="space-y-4" @submit.prevent="requestEmail">
          <UFormField label="New email address" required>
            <UInput v-model="email.next" type="email" autocomplete="email" class="w-full" autofocus />
          </UFormField>
          <UFormField label="Current password" required>
            <UInput v-model="email.password" type="password" autocomplete="current-password" class="w-full" />
          </UFormField>
          <UAlert v-if="emailError" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="emailError" />
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="emailOpen = false" />
          <UButton type="submit" form="email-change" label="Send confirmation link" :loading="emailSaving" :disabled="!email.next || !email.password" />
        </div>
      </template>
    </UModal>
  </section>
</template>
