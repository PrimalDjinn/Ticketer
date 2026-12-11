<script setup lang="ts">
/**
 * The second sign-in step, after a right password (or a password reset) on an account with two-factor sign-in: a code
 * from the authenticator app, a passkey, or a recovery code. Emits `done` once signed in.
 */
import { startAuthentication } from '@simplewebauthn/browser'

const props = defineProps<{ challenge: TwoFactorChallenge }>()
const emit = defineEmits<{ done: [result: { recoveryCodesLeft: number | null }]; cancel: [] }>()

const mode = ref<'code' | 'recovery'>(props.challenge.methods.authenticator ? 'code' : 'recovery')
const code = ref('')
const busy = ref<'code' | 'passkey' | null>(null)
const error = ref('')
const locked = ref(false)

async function finish(body: Record<string, unknown>) {
  const result = await $fetch<{ recoveryCodesLeft: number | null }>('/api/auth/two-factor', {
    method: 'POST',
    body: { token: props.challenge.token, ...body },
  })
  emit('done', { recoveryCodesLeft: result.recoveryCodesLeft })
}

function fail(e: unknown, fallback: string) {
  error.value = errorMessage(e, fallback)
  locked.value = (e as { statusCode?: number }).statusCode === 429
  if (errorCode(e) === 'challenge_expired') emit('cancel')
}

async function submitCode() {
  if (!code.value.trim()) return
  busy.value = 'code'
  error.value = ''
  try {
    await finish({ code: code.value.trim() })
  } catch (e) {
    code.value = ''
    fail(e, 'Could not check the code')
  } finally {
    busy.value = null
  }
}

async function usePasskey() {
  busy.value = 'passkey'
  error.value = ''
  try {
    const optionsJSON = await $fetch<Parameters<typeof startAuthentication>[0]['optionsJSON']>(
      '/api/auth/two-factor/passkey-options',
      { method: 'POST', body: { token: props.challenge.token } },
    )
    const passkey = await startAuthentication({ optionsJSON })
    await finish({ passkey })
  } catch (e) {
    if (!passkeyCancelled(e)) fail(e, 'Could not use the passkey')
  } finally {
    busy.value = null
  }
}

onMounted(() => {
  // Only a passkey: offer it straight away.
  if (
    !props.challenge.methods.authenticator &&
    props.challenge.methods.passkey &&
    !props.challenge.methods.recoveryCode
  )
    usePasskey()
})
</script>

<template>
  <div class="space-y-5">
    <div class="space-y-1 text-center">
      <UIcon name="i-lucide-shield-check" class="size-8 text-primary" />
      <h1 class="text-xl font-semibold text-highlighted">Two-factor sign-in</h1>
      <p class="text-sm text-muted">
        <template v-if="mode === 'code'">Enter the 6-digit code from your authenticator app.</template>
        <template v-else>Enter one of the recovery codes you saved. Each works once.</template>
      </p>
    </div>

    <form
      v-if="challenge.methods.authenticator || challenge.methods.recoveryCode"
      class="space-y-4"
      @submit.prevent="submitCode"
    >
      <UFormField :label="mode === 'code' ? 'Code' : 'Recovery code'">
        <UInput
          v-model="code"
          :inputmode="mode === 'code' ? 'numeric' : 'text'"
          autocomplete="one-time-code"
          :placeholder="mode === 'code' ? '123456' : 'xxxxx-xxxxx'"
          :maxlength="mode === 'code' ? 7 : 16"
          class="w-full font-mono"
          autofocus
        />
      </UFormField>
      <UAlert
        v-if="error && locked"
        color="warning"
        variant="subtle"
        icon="i-lucide-lock"
        title="Too many attempts"
        :description="`${error.replace(/^Too many attempts\.\s*/, '')} Sign-in is paused to protect the account.`"
      />
      <UAlert v-else-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="error" />
      <UButton
        type="submit"
        block
        label="Verify"
        :loading="busy === 'code'"
        :disabled="!code.trim() || busy === 'passkey'"
      />
    </form>
    <UAlert v-else-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="error" />

    <div class="space-y-2">
      <UButton
        v-if="challenge.methods.passkey"
        block
        color="neutral"
        variant="outline"
        icon="i-lucide-fingerprint"
        label="Use a passkey"
        :loading="busy === 'passkey'"
        :disabled="busy === 'code'"
        @click="usePasskey"
      />
      <UButton
        v-if="mode === 'code' && challenge.methods.recoveryCode"
        block
        color="neutral"
        variant="ghost"
        label="Use a recovery code"
        @click="((mode = 'recovery'), (code = ''), (error = ''))"
      />
      <UButton
        v-else-if="mode === 'recovery' && challenge.methods.authenticator"
        block
        color="neutral"
        variant="ghost"
        label="Use the authenticator app"
        @click="((mode = 'code'), (code = ''), (error = ''))"
      />
      <UButton block color="neutral" variant="link" label="Cancel" @click="emit('cancel')" />
    </div>
    <p class="text-center text-xs text-dimmed">
      Lost your phone and your recovery codes? Ask an admin of your team to reset two-factor sign-in.
    </p>
  </div>
</template>
