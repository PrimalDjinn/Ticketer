<script setup lang="ts">
/**
 * The apps' first screen (desktop and mobile only, app/native/plugin.client.ts): choose a workspace on the hosted
 * service or any self-hosted server, sign in through the system browser, and switch between saved servers.
 */
import { native, type AppInfo, type SavedServer, type ServerList, type UpdateInfo } from './bridge'

definePageMeta({ layout: false })
useSeoMeta({ title: 'Connect' })

const info = ref<AppInfo | null>(null)
const list = ref<ServerList>({ servers: [], active: null })
const mode = ref<'hosted' | 'self-hosted'>('hosted')
const address = ref('')
const busy = ref<string | null>(null)
const waiting = ref<SavedServer | null>(null)
const problem = ref<string | null>(null)
const update = ref<UpdateInfo | null | undefined>(undefined)

onMounted(async () => {
  ;[info.value, list.value] = await Promise.all([native.info(), native.servers()])
  address.value = `${info.value.hostedAddress.replace(/\/$/, '')}/`
})

watch(mode, (value) => {
  problem.value = null
  address.value = value === 'hosted' && info.value ? `${info.value.hostedAddress.replace(/\/$/, '')}/` : ''
})

/** Errors from the shell are `{ kind, message }` (apps/native/src-tauri/src/error.rs). */
function describe(error: unknown) {
  if (typeof error === 'string') return error
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string')
    return error.message
  return errorMessage(error)
}

/** Opens the app on a server: a full reload, so every page and connection starts again against it. */
async function open(server: SavedServer) {
  await native.activate(server.id)
  window.location.replace('/')
}

async function signIn(server: SavedServer) {
  problem.value = null
  waiting.value = server
  try {
    await native.signIn(server.id)
    await open({ ...server, signedIn: true })
  } catch (error) {
    problem.value = describe(error)
  } finally {
    waiting.value = null
  }
}

async function connect() {
  problem.value = null
  busy.value = 'connect'
  try {
    const checked = await native.checkServer(address.value.trim())
    const server = await native.addServer(checked, mode.value)
    list.value = await native.servers()
    busy.value = null
    await signIn(server)
  } catch (error) {
    problem.value = describe(error)
  } finally {
    busy.value = null
  }
}

async function remove(server: SavedServer) {
  busy.value = server.id
  try {
    await native.removeServer(server.id)
    list.value = await native.servers()
  } catch (error) {
    problem.value = describe(error)
  } finally {
    busy.value = null
  }
}

async function cancel() {
  await native.cancelSignIn().catch(() => {})
}

async function checkUpdate() {
  busy.value = 'update'
  problem.value = null
  try {
    update.value = await native.checkUpdate()
  } catch (error) {
    problem.value = describe(error)
  } finally {
    busy.value = null
  }
}

async function installUpdate() {
  busy.value = 'install'
  try {
    await native.installUpdate()
  } catch (error) {
    problem.value = describe(error)
    busy.value = null
  }
}
</script>

<template>
  <div class="relative isolate flex min-h-dvh items-center justify-center overflow-hidden bg-muted px-4 py-12">
    <div class="hero-glow pointer-events-none absolute inset-x-0 top-0 -z-10 h-[28rem]" aria-hidden="true" />
    <div class="w-full max-w-[24rem] space-y-6">
      <div class="text-center">
        <span class="mx-auto grid size-12 place-items-center rounded-[10px] bg-inverted text-inverted"
          ><UIcon name="i-lucide-ticket-check" class="size-7"
        /></span>
        <h1 class="mt-3 text-xl font-semibold text-highlighted">Welcome to Tenzi</h1>
        <p class="mt-1 text-sm text-muted">Choose where your team works.</p>
      </div>

      <!-- Waiting for the browser -->
      <div v-if="waiting" class="space-y-4 rounded-xl border border-default bg-default p-6 text-center shadow-float">
        <UIcon name="i-lucide-external-link" class="mx-auto size-8 text-primary" />
        <div>
          <p class="font-medium text-highlighted">Finish signing in in your browser</p>
          <p class="mt-1 text-sm text-muted">
            Sign in to {{ waiting.name }}, then choose <strong>Sign in</strong> to come back here.
          </p>
        </div>
        <UButton color="neutral" variant="outline" label="Cancel" @click="cancel" />
      </div>

      <template v-else>
        <!-- Saved servers -->
        <div
          v-if="list.servers.length"
          class="divide-y divide-default rounded-xl border border-default bg-default shadow-float"
        >
          <div v-for="server in list.servers" :key="server.id" class="flex items-center gap-3 px-4 py-3">
            <UIcon
              :name="server.kind === 'hosted' ? 'i-lucide-cloud' : 'i-lucide-server'"
              class="size-5 shrink-0 text-muted"
            />
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium text-highlighted">{{ server.name }}</p>
              <p class="truncate text-xs text-muted">
                {{ server.account ? `${server.account.name} · ` : '' }}{{ server.base }}
              </p>
            </div>
            <UButton
              v-if="server.signedIn"
              size="sm"
              :label="server.id === list.active ? 'Open' : 'Switch'"
              @click="open(server)"
            />
            <UButton v-else size="sm" variant="outline" label="Sign in" @click="signIn(server)" />
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              icon="i-lucide-trash-2"
              :aria-label="`Remove ${server.name}`"
              :loading="busy === server.id"
              @click="remove(server)"
            />
          </div>
        </div>

        <div class="space-y-4 rounded-xl border border-default bg-default p-6 shadow-float">
          <div class="grid grid-cols-2 gap-1 rounded-lg bg-elevated p-1 text-sm">
            <button
              type="button"
              class="rounded-md px-2 py-1.5"
              :class="mode === 'hosted' ? 'bg-default font-medium text-highlighted shadow-sm' : 'text-muted'"
              @click="mode = 'hosted'"
            >
              Sign in to Tenzi
            </button>
            <button
              type="button"
              class="rounded-md px-2 py-1.5"
              :class="mode === 'self-hosted' ? 'bg-default font-medium text-highlighted shadow-sm' : 'text-muted'"
              @click="mode = 'self-hosted'"
            >
              Connect to a server
            </button>
          </div>

          <form class="space-y-4" @submit.prevent="connect">
            <UFormField
              :label="mode === 'hosted' ? 'Workspace address' : 'Server address'"
              :help="
                mode === 'hosted'
                  ? 'The address you open your workspace at, with its name at the end.'
                  : 'The address your team opens Ticketer at.'
              "
            >
              <UInput
                v-model="address"
                type="url"
                inputmode="url"
                autocapitalize="off"
                autocorrect="off"
                spellcheck="false"
                :placeholder="
                  mode === 'hosted' ? 'https://tenzi-app.chiba.llc/your-team' : 'https://tickets.example.com'
                "
                required
                class="w-full"
              />
            </UFormField>
            <UButton
              type="submit"
              block
              :label="mode === 'hosted' ? 'Continue' : 'Connect'"
              :loading="busy === 'connect'"
              :disabled="!address.trim()"
            />
          </form>
          <p class="text-xs text-muted">
            You sign in in your browser. The app keeps your sign-in in this device's secure storage.
          </p>
        </div>
      </template>

      <UAlert v-if="problem" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="problem" />

      <div class="flex items-center justify-center gap-2 text-xs text-muted">
        <span v-if="info">Version {{ info.version }}</span>
        <template v-if="update === null"><span>· Up to date</span></template>
        <template v-else-if="update">
          <span>· {{ update.version }} is available</span>
          <UButton
            size="xs"
            variant="link"
            :label="update.installable ? 'Install and restart' : 'Download'"
            :loading="busy === 'install'"
            @click="installUpdate"
          />
        </template>
        <UButton
          v-else
          size="xs"
          color="neutral"
          variant="link"
          label="Check for updates"
          :loading="busy === 'update'"
          @click="checkUpdate"
        />
      </div>
    </div>
  </div>
</template>
