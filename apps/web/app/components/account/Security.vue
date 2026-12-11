<script setup lang="ts">
/**
 * Account > Security: two-factor sign-in with an authenticator app, passkeys and recovery codes. Changes need the
 * password on this device in the last 15 minutes; when it is older the server answers `reauth_required` and this asks
 * for it, then carries on.
 */
import { encode } from 'uqr'
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser'

const emit = defineEmits<{ changed: [security: SecurityDTO] }>()
const toast = useToast()
const { data: security, refresh } = await useFetch<SecurityDTO>('/api/account/security')

async function reload() {
  await refresh()
  if (security.value) emit('changed', security.value)
}

// Confirm the password, then retry the change that asked for it ----------------------------------------------------
const reauth = reactive({ open: false, password: '', error: '', busy: false })
let retry: (() => Promise<void>) | null = null

/** Runs a change; if the server wants the password first, asks for it and runs the change again. */
async function guarded(action: () => Promise<void>, fallback: string) {
  try {
    await action()
  } catch (e) {
    if (errorCode(e) === 'reauth_required') {
      retry = action
      Object.assign(reauth, { open: true, password: '', error: '', busy: false })
      return
    }
    toast.add({ title: errorMessage(e, fallback), color: 'error' })
  }
}

async function confirmPassword() {
  reauth.busy = true
  reauth.error = ''
  try {
    await $fetch('/api/account/security/confirm', { method: 'POST', body: { password: reauth.password } })
  } catch (e) {
    reauth.error = errorMessage(e, 'Could not check the password')
    reauth.busy = false
    return
  }
  reauth.open = false
  reauth.busy = false
  const action = retry
  retry = null
  if (action) await guarded(action, 'Could not make the change')
}

// Recovery codes (shown once) ------------------------------------------------------------------------------------------
const codes = reactive({ open: false, list: [] as string[], copied: false })
function showCodes(list: string[] | null) {
  if (!list?.length) return
  Object.assign(codes, { open: true, list, copied: false })
}
const { site } = useSite()
const codesText = computed(
  () => `${site.value.name} recovery codes\nEach code works once.\n\n${codes.list.join('\n')}\n`,
)
async function copyCodes() {
  await navigator.clipboard.writeText(codesText.value)
  codes.copied = true
  setTimeout(() => (codes.copied = false), 2000)
}
function downloadCodes() {
  downloadText('recovery-codes.txt', codesText.value)
}
function newCodes() {
  ask({
    title: 'Make new recovery codes?',
    description: 'Your current recovery codes stop working. Save the new ones somewhere safe.',
    label: 'Make new codes',
    color: 'primary',
    run: () =>
      guarded(async () => {
        const result = await $fetch<{ recoveryCodes: string[] }>('/api/account/two-factor/recovery-codes', {
          method: 'POST',
        })
        showCodes(result.recoveryCodes)
        await reload()
      }, 'Could not make new codes'),
  })
}

// Confirmation for removals --------------------------------------------------------------------------------------------
const confirm = reactive({
  open: false,
  title: '',
  description: '',
  label: '',
  color: 'error' as 'error' | 'primary',
  busy: false,
  run: null as null | (() => Promise<void>),
})
function ask(options: {
  title: string
  description: string
  label: string
  color?: 'error' | 'primary'
  run: () => Promise<void>
}) {
  Object.assign(confirm, { open: true, busy: false, color: 'error', ...options })
}
async function runConfirmed() {
  confirm.busy = true
  const run = confirm.run
  confirm.open = false
  try {
    await run?.()
  } finally {
    confirm.busy = false
  }
}

const turnsOff = computed(() => {
  const s = security.value
  return (removing: 'authenticator' | 'passkey') => {
    if (!s) return false
    const left =
      (s.authenticator.enabled && removing !== 'authenticator' ? 1 : 0) +
      s.passkeys.length -
      (removing === 'passkey' ? 1 : 0)
    return left < 1
  }
})

// Authenticator app ----------------------------------------------------------------------------------------------------
const app = reactive({
  open: false,
  secret: '',
  uri: '',
  code: '',
  error: '',
  busy: false,
  starting: false,
  showKey: false,
})
const qr = computed(() => (app.uri ? encode(app.uri, { ecc: 'M', border: 1 }) : null))
const groupedSecret = computed(() => app.secret.match(/.{1,4}/g)?.join(' ') ?? '')

async function startApp() {
  app.starting = true
  await guarded(async () => {
    const result = await $fetch<{ secret: string; uri: string }>('/api/account/two-factor/authenticator', {
      method: 'POST',
    })
    Object.assign(app, { open: true, secret: result.secret, uri: result.uri, code: '', error: '', showKey: false })
  }, 'Could not start setting up the app')
  app.starting = false
}

async function confirmApp() {
  app.busy = true
  app.error = ''
  try {
    const result = await $fetch<{ recoveryCodes: string[] | null }>('/api/account/two-factor/authenticator/confirm', {
      method: 'POST',
      body: { code: app.code },
    })
    app.open = false
    Object.assign(app, { secret: '', uri: '', code: '' })
    toast.add({
      title: 'Authenticator app set up',
      description: 'Sign-in now asks for a code from it.',
      color: 'success',
    })
    showCodes(result.recoveryCodes)
    await reload()
  } catch (e) {
    app.error = errorMessage(e, 'Could not check the code')
    app.code = ''
  } finally {
    app.busy = false
  }
}

function removeApp() {
  ask({
    title: 'Remove the authenticator app?',
    description: turnsOff.value('authenticator')
      ? 'You have no passkey, so two-factor sign-in turns off and your recovery codes stop working. Your password alone will sign you in.'
      : 'Sign-in will ask for a passkey or a recovery code instead.',
    label: 'Remove app',
    run: () =>
      guarded(async () => {
        await $fetch('/api/account/two-factor/authenticator', { method: 'DELETE' })
        toast.add({ title: 'Authenticator app removed', color: 'success' })
        await reload()
      }, 'Could not remove the app'),
  })
}

// Passkeys -------------------------------------------------------------------------------------------------------------
const passkeySupported = ref(false)
onMounted(() => (passkeySupported.value = browserSupportsWebAuthn()))
const passkey = reactive({ open: false, name: '', error: '', busy: false })

function openAddPasskey() {
  Object.assign(passkey, { open: true, name: deviceLabel(navigator.userAgent), error: '', busy: false })
}

async function addPasskey() {
  passkey.busy = true
  passkey.error = ''
  const name = passkey.name.trim()
  passkey.open = false
  await guarded(async () => {
    try {
      const optionsJSON = await $fetch<Parameters<typeof startRegistration>[0]['optionsJSON']>(
        '/api/account/passkeys/options',
        { method: 'POST' },
      )
      const response = await startRegistration({ optionsJSON })
      const result = await $fetch<{ recoveryCodes: string[] | null }>('/api/account/passkeys', {
        method: 'POST',
        body: { name, response },
      })
      toast.add({
        title: result.recoveryCodes ? 'Passkey added. Two-factor sign-in is on.' : 'Passkey added',
        description: result.recoveryCodes
          ? `After your password, sign-in now asks for “${name}” or a recovery code. It can also sign you in on its own.`
          : `“${name}” can sign you in, with or without your password.`,
        color: 'success',
      })
      showCodes(result.recoveryCodes)
      await reload()
    } catch (e) {
      if (errorCode(e) === 'reauth_required') throw e
      if (passkeyCancelled(e)) return
      toast.add({ title: passkeyErrorMessage(e, 'Could not add the passkey'), color: 'error' })
    }
  }, 'Could not add the passkey')
  passkey.busy = false
}

function removePasskey(item: PasskeyDTO) {
  ask({
    title: `Remove “${item.name}”?`,
    description: turnsOff.value('passkey')
      ? 'It is your last second factor, so two-factor sign-in turns off and your recovery codes stop working. Your password alone will sign you in.'
      : 'It will no longer sign you in. Remove it from your device or password manager too.',
    label: 'Remove passkey',
    run: () =>
      guarded(async () => {
        await $fetch(`/api/account/passkeys/${encodeURIComponent(item.id)}`, { method: 'DELETE' })
        toast.add({ title: `Removed “${item.name}”`, color: 'success' })
        await reload()
      }, 'Could not remove the passkey'),
  })
}
</script>

<template>
  <section v-if="security" id="security" class="scroll-mt-4 space-y-4">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 class="flex items-center gap-2 font-semibold text-highlighted">
          Two-factor sign-in
          <UBadge
            v-if="security.available"
            :label="security.enabled ? 'On' : 'Off'"
            :color="security.enabled ? 'success' : 'neutral'"
            variant="subtle"
            size="sm"
          />
        </h2>
        <p class="mt-1 text-sm text-muted">
          <template v-if="!security.available"
            >You sign in without a password here (single sign-on or a link from another app). Your identity provider
            protects your account.</template
          >
          <template v-else
            >After your password, sign-in asks for a code from an authenticator app or a passkey, so a stolen password
            isn't enough.</template
          >
        </p>
      </div>
    </div>

    <UAlert
      v-if="security.required && !security.enabled"
      color="warning"
      variant="subtle"
      icon="i-lucide-shield-alert"
      title="Your team requires two-factor sign-in"
      description="Set up an authenticator app or add a passkey to keep using Tenzi."
    />

    <div v-if="security.available" class="divide-y divide-default rounded-lg border border-default">
      <!-- Authenticator app -->
      <div class="flex items-start justify-between gap-4 px-4 py-3">
        <div class="flex min-w-0 gap-3">
          <UIcon name="i-lucide-smartphone" class="mt-0.5 size-5 shrink-0 text-muted" />
          <div>
            <p class="text-sm font-medium text-highlighted">Authenticator app</p>
            <p class="text-sm text-muted">
              <template v-if="security.authenticator.enabled"
                >Set up {{ formatDate(security.authenticator.addedAt!) }}. Sign-in asks for a 6-digit code from
                it.</template
              >
              <template v-else
                >Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden or any app that shows 6-digit
                codes.</template
              >
            </p>
          </div>
        </div>
        <UButton
          v-if="security.authenticator.enabled"
          size="sm"
          color="neutral"
          variant="outline"
          label="Remove"
          @click="removeApp"
        />
        <UButton v-else size="sm" label="Set up" icon="i-lucide-qr-code" :loading="app.starting" @click="startApp" />
      </div>

      <!-- Passkeys -->
      <div class="space-y-3 px-4 py-3">
        <div class="flex items-start justify-between gap-4">
          <div class="flex min-w-0 gap-3">
            <UIcon name="i-lucide-fingerprint" class="mt-0.5 size-5 shrink-0 text-muted" />
            <div>
              <p class="text-sm font-medium text-highlighted">Passkeys</p>
              <p class="text-sm text-muted">
                Your fingerprint, face or screen lock, or a security key. Use one after your password, or on its own
                with <strong>Sign in with a passkey</strong>.
              </p>
              <p v-if="!passkeySupported" class="mt-1 text-xs text-warning">This browser doesn't support passkeys.</p>
            </div>
          </div>
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide-plus"
            label="Add a passkey"
            :loading="passkey.busy"
            :disabled="!passkeySupported"
            @click="openAddPasskey"
          />
        </div>
        <ul v-if="security.passkeys.length" class="divide-y divide-default rounded-md border border-default">
          <li v-for="item in security.passkeys" :key="item.id" class="flex items-center gap-3 px-3 py-2">
            <div class="min-w-0 flex-1">
              <p class="flex flex-wrap items-center gap-2 text-sm font-medium text-highlighted">
                {{ item.name }}
                <UBadge v-if="item.synced" label="Synced" size="sm" variant="soft" color="neutral" />
              </p>
              <p class="text-xs text-muted">
                Added {{ formatDate(item.createdAt) }} ·
                <template v-if="item.lastUsedAt">last used <NuxtTime :datetime="item.lastUsedAt" relative /></template>
                <template v-else>not used yet</template>
              </p>
            </div>
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              label="Remove"
              :aria-label="`Remove ${item.name}`"
              @click="removePasskey(item)"
            />
          </li>
        </ul>
      </div>

      <!-- Recovery codes -->
      <div v-if="security.enabled" class="flex items-start justify-between gap-4 px-4 py-3">
        <div class="flex min-w-0 gap-3">
          <UIcon name="i-lucide-life-buoy" class="mt-0.5 size-5 shrink-0 text-muted" />
          <div>
            <p class="text-sm font-medium text-highlighted">Recovery codes</p>
            <p class="text-sm" :class="security.recoveryCodes.remaining < 3 ? 'text-warning' : 'text-muted'">
              {{ security.recoveryCodes.remaining }} of 10 left. Each signs you in once if you lose your phone or
              passkeys.
            </p>
          </div>
        </div>
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-refresh-cw"
          label="Make new codes"
          @click="newCodes"
        />
      </div>
    </div>

    <!-- Confirm the password -->
    <UModal
      v-model:open="reauth.open"
      title="Confirm your password"
      description="Security changes need your password. You won't be asked again for 15 minutes."
    >
      <template #body>
        <form id="reauth-form" class="space-y-4" @submit.prevent="confirmPassword">
          <UFormField label="Password">
            <UInput
              v-model="reauth.password"
              type="password"
              autocomplete="current-password"
              class="w-full"
              autofocus
            />
          </UFormField>
          <UAlert
            v-if="reauth.error"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            :title="reauth.error"
          />
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="reauth.open = false" />
          <UButton
            type="submit"
            form="reauth-form"
            label="Confirm"
            :loading="reauth.busy"
            :disabled="!reauth.password"
          />
        </div>
      </template>
    </UModal>

    <!-- Set up the authenticator app -->
    <UModal v-model:open="app.open" title="Set up an authenticator app" :dismissible="false">
      <template #body>
        <form id="app-form" class="space-y-4 text-sm" @submit.prevent="confirmApp">
          <p class="text-muted">1. Scan this QR code with your authenticator app.</p>
          <div class="flex justify-center">
            <svg
              v-if="qr"
              :viewBox="`0 0 ${qr.size} ${qr.size}`"
              class="size-48 rounded-md bg-white p-2"
              role="img"
              aria-label="QR code for your authenticator app"
              shape-rendering="crispEdges"
            >
              <template v-for="(row, y) in qr.data" :key="y">
                <rect v-for="(on, x) in row" v-show="on" :key="x" :x="x" :y="y" width="1" height="1" fill="black" />
              </template>
            </svg>
          </div>
          <div class="text-center">
            <UButton
              v-if="!app.showKey"
              size="xs"
              variant="link"
              color="neutral"
              label="Can't scan it? Enter a key instead"
              @click="app.showKey = true"
            />
            <div v-else class="space-y-1">
              <p class="text-xs text-muted">Enter this key in the app (time-based, 6 digits):</p>
              <p class="font-mono text-sm break-all text-highlighted select-all">{{ groupedSecret }}</p>
            </div>
          </div>
          <UFormField label="2. Enter the 6-digit code the app shows">
            <UInput
              v-model="app.code"
              inputmode="numeric"
              autocomplete="one-time-code"
              placeholder="123456"
              maxlength="7"
              class="w-full font-mono"
            />
          </UFormField>
          <UAlert v-if="app.error" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="app.error" />
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="app.open = false" />
          <UButton
            type="submit"
            form="app-form"
            label="Turn on"
            :loading="app.busy"
            :disabled="app.code.replace(/\s/g, '').length !== 6"
          />
        </div>
      </template>
    </UModal>

    <!-- Name a new passkey -->
    <UModal
      v-model:open="passkey.open"
      title="Add a passkey"
      description="Your browser or password manager will ask you to create it."
    >
      <template #body>
        <form id="passkey-form" class="space-y-4" @submit.prevent="addPasskey">
          <UAlert
            v-if="!security.enabled"
            color="neutral"
            variant="subtle"
            icon="i-lucide-shield-check"
            title="Adding a passkey turns on two-factor sign-in"
            description="After your password, sign-in will ask for a passkey or a recovery code. You'll get recovery codes to save next."
          />
          <UFormField label="Name" help="So you can tell your passkeys apart, e.g. “Work laptop” or “YubiKey”.">
            <UInput v-model="passkey.name" maxlength="60" class="w-full" autofocus />
          </UFormField>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="passkey.open = false" />
          <UButton
            type="submit"
            form="passkey-form"
            label="Continue"
            icon="i-lucide-fingerprint"
            :disabled="!passkey.name.trim()"
          />
        </div>
      </template>
    </UModal>

    <!-- Recovery codes, shown once -->
    <UModal v-model:open="codes.open" title="Save your recovery codes" :dismissible="false">
      <template #body>
        <div class="space-y-4 text-sm">
          <p class="text-muted">
            If you lose your phone or passkeys, each code signs you in once. Keep them somewhere safe, like a password
            manager. <strong>They won't be shown again.</strong>
          </p>
          <ul class="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-md bg-elevated/60 p-4 font-mono text-highlighted">
            <li v-for="code in codes.list" :key="code" class="select-all">{{ code }}</li>
          </ul>
          <div class="flex flex-wrap gap-2">
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              :icon="codes.copied ? 'i-lucide-check' : 'i-lucide-copy'"
              :label="codes.copied ? 'Copied' : 'Copy'"
              @click="copyCodes"
            />
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-download"
              label="Download"
              @click="downloadCodes"
            />
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end">
          <UButton label="I've saved them" @click="codes.open = false" />
        </div>
      </template>
    </UModal>

    <!-- Confirm a removal -->
    <UModal v-model:open="confirm.open" :title="confirm.title" :description="confirm.description">
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="confirm.open = false" />
          <UButton :label="confirm.label" :color="confirm.color" :loading="confirm.busy" @click="runConfirmed" />
        </div>
      </template>
    </UModal>
  </section>
</template>
