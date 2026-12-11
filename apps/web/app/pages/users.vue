<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { z } from 'zod'

const roleSchema = z.enum(USER_ROLES)

definePageMeta({ middleware: ['auth', 'admin'] })
useSeoMeta({ title: 'People' })

type Row = PublicUser & {
  displayName: string | null
  createdAt: string | number
  githubLogin: string | null
  suspendedAt: string | number | null
  lastActiveAt: string | number | null
  twoFactor: boolean
  hasPassword: boolean
}
const { user: me } = useUserSession()
const toast = useToast()
const { data: users, refresh } = await useFetch<Row[]>('/api/users', { default: () => [], deep: true })
const search = ref('')
const group = ref<'all' | 'team' | 'external'>('all')
const roleFilter = ref<'any' | UserRole | 'suspended'>('any')
const roleFilterItems = [
  { label: 'Any role', value: 'any' },
  ...USER_ROLES.map((value) => ({ label: roleMeta[value].label, value, icon: roleMeta[value].icon })),
  { type: 'separator' as const },
  { label: 'Suspended', value: 'suspended', icon: 'i-lucide-ban' },
]
const counts = computed(() => ({
  all: users.value.length,
  team: users.value.filter((u) => roleMeta[u.role].internal).length,
  external: users.value.filter((u) => !roleMeta[u.role].internal).length,
}))
const groupTabs = computed(() => [
  { label: 'Everyone', value: 'all', badge: String(counts.value.all) },
  { label: 'Team', value: 'team', badge: String(counts.value.team) },
  { label: 'External', value: 'external', badge: String(counts.value.external) },
])
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return users.value.filter(
    (u) =>
      (group.value === 'all' || (group.value === 'team') === roleMeta[u.role].internal) &&
      (roleFilter.value === 'any' || (roleFilter.value === 'suspended' ? u.suspended : u.role === roleFilter.value)) &&
      (!q || u.name.toLowerCase().includes(q) || u.username?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q)),
  )
})

const roleOptions = [
  { type: 'label' as const, label: 'Team' },
  ...(['admin', 'member', 'viewer'] as const).map((value) => ({ value, label: roleMeta[value].label, description: roleMeta[value].description, icon: roleMeta[value].icon })),
  { type: 'separator' as const },
  { type: 'label' as const, label: 'Outside the team' },
  { value: 'external' as const, label: roleMeta.external.label, description: roleMeta.external.description, icon: roleMeta.external.icon },
]

async function setRole(row: Row, role: UserRole) {
  const previous = row.role
  row.role = role
  try {
    await $fetch(`/api/users/${row.id}`, { method: 'PATCH', body: { role } })
    row.isAdmin = role === 'admin'
    row.isInternal = roleMeta[role].internal
    toast.add({ title: `${row.name} is now ${rolePhrase(role)}`, color: 'success' })
  } catch (e) {
    row.role = previous
    toast.add({ title: errorMessage(e), color: 'error' })
    await refresh()
  }
}

const githubMember = ref<Row | null>(null)
const githubOpen = computed({ get: () => !!githubMember.value, set: (open) => { if (!open) githubMember.value = null } })
const githubLogin = ref('')
const githubBusy = ref(false)
const githubError = ref('')
const canMapGithub = (row: Row) => STAFF_ROLES.some((role) => role === row.role)

function editGithub(row: Row) {
  githubMember.value = row
  githubLogin.value = row.githubLogin ?? ''
  githubError.value = ''
}

async function saveGithub(login: string | null) {
  const row = githubMember.value
  if (!row || githubBusy.value) return
  githubBusy.value = true
  githubError.value = ''
  try {
    const saved = await $fetch(`/api/users/${row.id}/github-assignee`, { method: 'PUT', body: { login } })
    row.githubLogin = saved.login
    githubMember.value = null
    toast.add({ title: saved.login ? `Linked GitHub account @${saved.login}` : 'Unlinked GitHub account', color: 'success' })
  } catch (e) {
    githubError.value = errorMessage(e, 'Could not save the GitHub mapping')
  } finally {
    githubBusy.value = false
  }
}

// Invitations and who may sign up without one.
const { data: invites, refresh: refreshInvites } = await useFetch<InviteDTO[]>('/api/invites', { default: () => [] })
const { data: settings } = await useFetch<{ signup: SignupMode }>('/api/settings', { deep: true })
const inviteOpen = ref(false)
const renewed = ref<InviteCreated | null>(null)
const busyInvite = ref<number | null>(null)

const signupOptions = [
  { value: 'invite', label: 'Invitation only', description: 'People join through an invitation link' },
  { value: 'external', label: 'Anyone, as external', description: 'Customer portal: their own tickets, public issues and support chat' },
  { value: 'viewer', label: 'Anyone, as viewer', description: 'Joins the team with read-only access' },
  { value: 'member', label: 'Anyone, as member', description: 'Joins the team and can edit tasks and tickets' },
] satisfies { value: SignupMode; label: string; description: string }[]
const signupSchema = z.enum(SIGNUP_MODES)

async function setSignup(value: unknown) {
  if (!settings.value) return
  const previous = settings.value.signup
  const signup = signupSchema.parse(value)
  settings.value.signup = signup
  try {
    await $fetch('/api/settings', { method: 'PATCH', body: { signup } })
    toast.add({ title: signup === 'invite' ? 'Sign-up is now by invitation only' : `Anyone can now sign up as ${rolePhrase(signup)}`, color: 'success' })
  } catch (e) {
    settings.value.signup = previous
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}

function openInvite() {
  renewed.value = null
  inviteOpen.value = true
}

// New > Invite people in the sidebar opens People with ?new=1.
useCreateIntent(openInvite)

async function resend(invite: InviteDTO) {
  busyInvite.value = invite.id
  try {
    renewed.value = await $fetch<InviteCreated>(`/api/invites/${invite.id}/resend`, { method: 'POST' })
    inviteOpen.value = true
    await refreshInvites()
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not renew the invitation'), color: 'error' })
  } finally {
    busyInvite.value = null
  }
}

async function revoke(invite: InviteDTO) {
  busyInvite.value = invite.id
  try {
    await $fetch(`/api/invites/${invite.id}`, { method: 'DELETE' })
    invites.value = invites.value.filter((i) => i.id !== invite.id)
    toast.add({ title: `Invitation for ${invite.email} revoked`, color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    busyInvite.value = null
  }
}

const columns: TableColumn<Row>[] = [
  { accessorKey: 'name', header: 'Name' },
  { accessorKey: 'lastActiveAt', header: 'Last active' },
  { accessorKey: 'twoFactor', header: '2FA' },
  { accessorKey: 'createdAt', header: 'Joined' },
  { accessorKey: 'role', header: 'Role' },
  { id: 'actions', header: () => h('span', { class: 'sr-only' }, 'Actions') },
]

// Deleting someone (e.g. a data-deletion request). Their tickets stay by default, without their name.
const deleting = ref<Row | null>(null)
const deleteOpen = computed({ get: () => !!deleting.value, set: (v) => !v && (deleting.value = null) })
const deleteTickets = ref(false)
const deleteConfirm = ref('')
const deleteBusy = ref(false)
function askDelete(row: Row) {
  deleting.value = row
  deleteTickets.value = false
  deleteConfirm.value = ''
}
async function confirmDelete() {
  const row = deleting.value
  if (!row) return
  deleteBusy.value = true
  try {
    await $fetch(`/api/users/${row.id}`, { method: 'DELETE', query: { tickets: deleteTickets.value ? 'delete' : 'keep' } })
    users.value = users.value.filter((u) => u.id !== row.id)
    toast.add({ title: `${row.name}'s account was deleted`, color: 'success' })
    deleting.value = null
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not delete the account'), color: 'error' })
  } finally {
    deleteBusy.value = false
  }
}
// Row actions
function actionsFor(row: Row) {
  const self = row.id === me.value?.id
  return [
    [
      { label: 'Edit display name', icon: 'i-lucide-pencil', onSelect: () => editName(row) },
      { label: 'Send password reset link', icon: 'i-lucide-key-round', disabled: row.suspended || !row.email, onSelect: () => sendReset(row) },
      ...(row.twoFactor && !self ? [{ label: 'Reset two-factor sign-in…', icon: 'i-lucide-shield-off', onSelect: () => (resettingTwoFactor.value = row) }] : []),
    ],
    self
      ? []
      : [
          row.suspended
            ? { label: 'Reactivate', icon: 'i-lucide-user-check', onSelect: () => (suspending.value = row) }
            : { label: 'Suspend…', icon: 'i-lucide-ban', onSelect: () => (suspending.value = row) },
          { label: 'Delete account…', icon: 'i-lucide-user-x', color: 'error' as const, onSelect: () => askDelete(row) },
        ],
  ].filter((group) => group.length)
}

// Display name: admins can change it (not the username, email or password).
const naming = ref<Row | null>(null)
const nameOpen = computed({ get: () => !!naming.value, set: (v) => !v && (naming.value = null) })
const nameDraft = ref('')
const nameBusy = ref(false)
const nameError = computed(() => {
  const cleaned = cleanDisplayName(nameDraft.value)
  return cleaned ? displayNameProblem(cleaned) : null
})
function editName(row: Row) {
  naming.value = row
  nameDraft.value = row.displayName ?? ''
}
async function saveName() {
  const row = naming.value
  if (!row || nameError.value) return
  nameBusy.value = true
  try {
    const saved = await $fetch<PublicUser>(`/api/users/${row.id}`, { method: 'PATCH', body: { displayName: cleanDisplayName(nameDraft.value) } })
    Object.assign(row, { name: saved.name, displayName: cleanDisplayName(nameDraft.value) })
    toast.add({ title: 'Display name saved', color: 'success' })
    naming.value = null
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not save the name'), color: 'error' })
  } finally {
    nameBusy.value = false
  }
}

async function sendReset(row: Row) {
  try {
    await $fetch(`/api/users/${row.id}/password-reset`, { method: 'POST' })
    toast.add({ title: `Password reset link sent to ${row.email}`, description: 'It works for one hour.', color: 'success' })
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not send the link'), color: 'error' })
  }
}

// Reset two-factor sign-in (they lost their phone and recovery codes), after a confirmation.
const resettingTwoFactor = ref<Row | null>(null)
const resetTwoFactorOpen = computed({ get: () => !!resettingTwoFactor.value, set: (v) => !v && (resettingTwoFactor.value = null) })
const resetTwoFactorBusy = ref(false)
async function confirmResetTwoFactor() {
  const row = resettingTwoFactor.value
  if (!row) return
  resetTwoFactorBusy.value = true
  try {
    await $fetch(`/api/users/${row.id}/two-factor-reset`, { method: 'POST' })
    row.twoFactor = false
    toast.add({ title: `Two-factor sign-in reset for ${row.name}`, description: 'They were told by email.', color: 'success' })
    resettingTwoFactor.value = null
  } catch (e) {
    toast.add({ title: errorMessage(e, 'Could not reset two-factor sign-in'), color: 'error' })
  } finally {
    resetTwoFactorBusy.value = false
  }
}

// Suspend and reactivate, after a confirmation.
const suspending = ref<Row | null>(null)
const suspendOpen = computed({ get: () => !!suspending.value, set: (v) => !v && (suspending.value = null) })
const suspendBusy = ref(false)
async function confirmSuspend() {
  const row = suspending.value
  if (!row) return
  suspendBusy.value = true
  const action = row.suspended ? 'reactivate' : 'suspend'
  try {
    const result = await $fetch<{ released?: { tickets: number; conversations: number } }>(`/api/users/${row.id}/${action}`, { method: 'POST' })
    const released = result.released
    const freed = released && released.tickets + released.conversations > 0
      ? [released.tickets && `${released.tickets} ticket${released.tickets === 1 ? '' : 's'}`, released.conversations && `${released.conversations} chat${released.conversations === 1 ? '' : 's'}`].filter(Boolean).join(' and ') + ' went back to the unassigned queue.'
      : undefined
    toast.add({ title: action === 'suspend' ? `${row.name} is suspended` : `${row.name} can sign in again`, description: freed, color: 'success' })
    suspending.value = null
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e, `Could not ${action} the account`), color: 'error' })
  } finally {
    suspendBusy.value = false
  }
}

const signupWarning = computed(() => settings.value && (settings.value.signup === 'member' || settings.value.signup === 'viewer'))
</script>

<template>
  <UDashboardPanel id="users">
    <template #header>
      <AppNavbar title="People" />
    </template>
    <template #body>
      <div class="flex flex-wrap items-center gap-3">
        <UInput v-model="search" icon="i-lucide-search" placeholder="Search people…" class="w-full sm:w-64" />
        <UTabs v-model="group" :items="groupTabs" :content="false" size="sm" variant="pill" class="w-full sm:w-auto" />
        <USelect v-model="roleFilter" :items="roleFilterItems" icon="i-lucide-filter" aria-label="Filter by role" class="w-full sm:w-40" />
        <div class="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
          <USelect
            v-if="settings"
            :model-value="settings.signup"
            :items="signupOptions"
            icon="i-lucide-door-open"
            aria-label="Who can sign up"
            class="min-w-0 flex-1 sm:w-52 sm:flex-none"
            :ui="{ content: 'min-w-80' }"
            @update:model-value="setSignup"
          />
          <UButton icon="i-lucide-user-plus" label="Invite" @click="openInvite" />
        </div>
      </div>
      <UAlert
        v-if="signupWarning"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        title="Anyone who finds the sign-up page joins your team"
        :description="`New accounts become ${settings?.signup === 'member' ? 'members who can edit projects, tasks and tickets' : 'viewers who can read every project and ticket'}. Choose “Anyone, as external” for a customer portal.`"
      />

      <section v-if="invites.length" aria-labelledby="pending-invites" class="rounded-lg border border-default">
        <h2 id="pending-invites" class="border-b border-default px-4 py-2.5 text-sm font-medium text-highlighted">
          Pending invitations <span class="font-normal text-muted">({{ invites.length }})</span>
        </h2>
        <ul class="divide-y divide-default">
          <li v-for="invite in invites" :key="invite.id" class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
            <UIcon name="i-lucide-mail" class="size-4 shrink-0 text-dimmed" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium text-highlighted">{{ invite.email }}</p>
              <p class="text-xs text-muted">
                <span>{{ roleMeta[invite.role].label }}</span>
                <template v-if="invite.invitedBy"> · invited by {{ invite.invitedBy }}</template>
                ·
                <span v-if="invite.expired" class="text-warning">expired</span>
                <template v-else>expires <NuxtTime :datetime="invite.expiresAt" relative :title="formatDateTime(invite.expiresAt)" /></template>
              </p>
            </div>
            <div class="flex gap-1">
              <UButton
                size="sm"
                color="neutral"
                variant="ghost"
                icon="i-lucide-refresh-cw"
                :label="invite.expired ? 'Renew' : 'Resend'"
                :loading="busyInvite === invite.id"
                @click="resend(invite)"
              />
              <UButton size="sm" color="error" variant="ghost" icon="i-lucide-x" label="Revoke" :disabled="busyInvite === invite.id" @click="revoke(invite)" />
            </div>
          </li>
        </ul>
      </section>
      <UTable :data="filtered" :columns="columns">
        <template #name-cell="{ row }">
          <div class="flex items-center gap-3">
            <UserAvatar :user="row.original" size="sm" :class="row.original.suspended && 'opacity-50 grayscale'" />
            <div class="min-w-0">
              <p class="flex flex-wrap items-center gap-1.5 font-medium text-highlighted">
                {{ row.original.name }}
                <span v-if="row.original.username && row.original.username !== row.original.name" class="text-xs font-normal text-muted">@{{ row.original.username }}</span>
                <UBadge v-if="row.original.suspended" label="Suspended" color="error" variant="subtle" size="sm" icon="i-lucide-ban" />
                <UBadge v-if="!roleMeta[row.original.role].internal" label="External" color="neutral" variant="subtle" size="sm" icon="i-lucide-globe" />
              </p>
              <p class="truncate text-xs text-muted">{{ row.original.email }}</p>
            </div>
          </div>
        </template>
        <template #lastActiveAt-cell="{ row }">
          <NuxtTime v-if="row.original.lastActiveAt" :datetime="row.original.lastActiveAt" relative :title="formatDateTime(row.original.lastActiveAt)" class="text-sm text-muted" />
          <span v-else class="text-sm text-dimmed">Not recorded</span>
        </template>
        <template #twoFactor-cell="{ row }">
          <UBadge v-if="row.original.twoFactor" label="On" color="success" variant="subtle" size="sm" icon="i-lucide-shield-check" />
          <UTooltip v-else-if="!row.original.hasPassword" text="Signs in with single sign-on or another app">
            <span class="text-sm text-dimmed">SSO</span>
          </UTooltip>
          <span v-else class="text-sm text-dimmed">Off</span>
        </template>
        <template #createdAt-cell="{ row }">
          <span class="text-sm text-muted">{{ formatDate(row.original.createdAt) }}</span>
        </template>
        <template #role-cell="{ row }">
          <USelect
            :model-value="row.original.role"
            :items="roleOptions"
            :disabled="row.original.id === me?.id"
            :aria-label="`Role for ${row.original.name}`"
            class="w-36"
            :ui="{ content: 'min-w-72' }"
            @update:model-value="(v) => setRole(row.original, roleSchema.parse(v))"
          />
        </template>
        <template #actions-cell="{ row }">
          <div class="flex justify-end">
            <UTooltip v-if="row.original.githubLogin || canMapGithub(row.original)" :text="row.original.githubLogin ? `GitHub: ${row.original.githubLogin}` : 'Link GitHub account'">
              <UButton icon="i-lucide-github" color="neutral" variant="ghost" size="sm" :aria-label="`GitHub account for ${row.original.name}`" @click="editGithub(row.original)" />
            </UTooltip>
            <UDropdownMenu :items="actionsFor(row.original)" :content="{ align: 'end' }">
              <UButton icon="i-lucide-ellipsis" color="neutral" variant="ghost" size="sm" :aria-label="`More actions for ${row.original.name}`" />
            </UDropdownMenu>
          </div>
        </template>
      </UTable>
      <UModal v-model:open="githubOpen" :title="`GitHub account for ${githubMember?.name}`" description="This link is only used to sync issue assignees. It does not grant sign-in access." :dismissible="!githubBusy">
        <template #body>
          <form id="github-assignee-form" @submit.prevent="saveGithub(githubLogin.trim())">
            <UFormField label="GitHub username" :error="githubError || undefined">
              <UInput v-model="githubLogin" autocomplete="off" class="w-full" :disabled="githubBusy" autofocus />
            </UFormField>
          </form>
        </template>
        <template #footer>
          <UButton v-if="githubMember?.githubLogin" label="Unlink" color="error" variant="ghost" :disabled="githubBusy" @click="saveGithub(null)" />
          <div class="ml-auto flex gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" :disabled="githubBusy" @click="githubMember = null" />
            <UButton label="Save" type="submit" form="github-assignee-form" :loading="githubBusy" :disabled="!githubLogin.trim() || !githubMember || !canMapGithub(githubMember)" />
          </div>
        </template>
      </UModal>
      <UModal v-model:open="deleteOpen" :title="`Delete ${deleting?.name}'s account?`" description="This can't be undone.">
        <template #body>
          <div v-if="deleting" class="space-y-4 text-sm">
            <p class="text-muted">
              Removes their profile, sign-in details, notifications, support conversations and direct messages. Tasks and project history stay,
              showing "Deleted user".
            </p>
            <UCheckbox
              v-model="deleteTickets"
              label="Also delete every ticket they opened"
              description="Including public issues. Their replies on other tickets are blanked. Leave unticked to keep tickets for your records, without their name."
            />
            <UFormField :label="`Type ${deleting.username} to confirm`">
              <UInput v-model="deleteConfirm" autocomplete="off" class="w-full" autofocus />
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="deleting = null" />
            <UButton
              label="Delete account"
              color="error"
              icon="i-lucide-trash-2"
              :loading="deleteBusy"
              :disabled="deleteConfirm.trim() !== deleting?.username"
              @click="confirmDelete"
            />
          </div>
        </template>
      </UModal>
      <UModal v-model:open="nameOpen" :title="`Display name for @${naming?.username}`" description="What everyone sees. Leave it empty to show their username. Their username, email and password stay theirs to change.">
        <template #body>
          <form id="display-name-form" @submit.prevent="saveName">
            <UFormField label="Display name" :error="nameError ?? undefined">
              <UInput v-model="nameDraft" :placeholder="naming?.username ?? ''" maxlength="60" class="w-full" autofocus />
            </UFormField>
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="naming = null" />
            <UButton label="Save" type="submit" form="display-name-form" :loading="nameBusy" :disabled="!!nameError" />
          </div>
        </template>
      </UModal>
      <UModal
        v-model:open="suspendOpen"
        :title="suspending?.suspended ? `Reactivate ${suspending?.name}?` : `Suspend ${suspending?.name}?`"
        :description="suspending?.suspended ? 'They can sign in again. Devices that were signed out stay signed out.' : 'They can be reactivated at any time.'"
      >
        <template #body>
          <ul v-if="suspending && !suspending.suspended" class="list-disc space-y-1 pl-5 text-sm text-muted">
            <li>They're signed out everywhere and can't sign in, by password, single sign-on or links from other apps.</li>
            <li>Their access tokens and connected apps stop working.</li>
            <li>They can't be assigned work or @mentioned, and get no notification emails or push.</li>
            <li>Their open tickets and support chats go back to the unassigned queue. Their tasks stay assigned to them until you reassign them.</li>
            <li>Everything they wrote stays, under their name.</li>
          </ul>
          <p v-else class="text-sm text-muted">Their access tokens work again too, unless they expired.</p>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="suspending = null" />
            <UButton
              :label="suspending?.suspended ? 'Reactivate' : 'Suspend account'"
              :color="suspending?.suspended ? 'primary' : 'error'"
              :icon="suspending?.suspended ? 'i-lucide-user-check' : 'i-lucide-ban'"
              :loading="suspendBusy"
              @click="confirmSuspend"
            />
          </div>
        </template>
      </UModal>
      <UModal
        v-model:open="resetTwoFactorOpen"
        :title="`Reset two-factor sign-in for ${resettingTwoFactor?.name}?`"
        description="For someone who lost their phone or passkeys and their recovery codes."
      >
        <template #body>
          <ul class="list-disc space-y-1 pl-5 text-sm text-muted">
            <li>Their authenticator app, passkeys and recovery codes are removed. Their password alone signs them in.</li>
            <li>They're told by email. Make sure they asked for this: check with them another way than email.</li>
            <li>If the team requires two-factor sign-in, they're asked to set it up again after signing in.</li>
          </ul>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="resettingTwoFactor = null" />
            <UButton label="Reset two-factor" color="error" icon="i-lucide-shield-off" :loading="resetTwoFactorBusy" @click="confirmResetTwoFactor" />
          </div>
        </template>
      </UModal>
      <InviteModal v-model:open="inviteOpen" :created="renewed" @invited="refreshInvites()" />
    </template>
  </UDashboardPanel>
</template>
