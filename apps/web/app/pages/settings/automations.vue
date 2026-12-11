<script setup lang="ts">
/** Settings → Automations: when something happens and conditions hold, do things. See docs/admin/automations.md. */
definePageMeta({ middleware: ['auth', 'admin'] })

type FieldInfo = { label: string; kind: 'text' | 'enum' | 'person' | 'boolean' | 'label'; options?: string[] }
interface Payload {
  automations: AutomationDTO[]
  fields: Record<AutomationTrigger, Record<string, FieldInfo>>
  people: { id: string; name: string; agent: boolean }[]
  projects: { id: number; name: string }[]
  labels: LabelDTO[]
}

const toast = useToast()
const { data, refresh } = await useFetch<Payload>('/api/settings/automations', {
  default: () => ({ automations: [], fields: {} as Payload['fields'], people: [], projects: [], labels: [] }),
})

const TRIGGERS: { value: AutomationTrigger; label: string }[] = [
  { value: 'ticket.created', label: 'A ticket is opened' },
  { value: 'ticket.updated', label: 'A ticket changes' },
  { value: 'ticket.comment.created', label: 'A ticket gets a reply or internal note' },
  { value: 'task.created', label: 'A task is created' },
  { value: 'task.updated', label: 'A task changes' },
  { value: 'task.comment.created', label: 'A task gets a comment' },
]
const OPERATORS: { value: AutomationOperator; label: string; needsValue: boolean }[] = [
  { value: 'equals', label: 'is', needsValue: true },
  { value: 'not_equals', label: 'is not', needsValue: true },
  { value: 'contains', label: 'contains', needsValue: true },
  { value: 'not_contains', label: 'doesn’t contain', needsValue: true },
  { value: 'is_set', label: 'is set', needsValue: false },
  { value: 'is_not_set', label: 'is empty', needsValue: false },
  { value: 'changed', label: 'changed', needsValue: false },
]
const ACTIONS: { value: AutomationAction['type']; label: string; area: 'ticket' | 'task' | 'any' }[] = [
  { value: 'ticket.set_status', label: 'Set the ticket’s status', area: 'ticket' },
  { value: 'ticket.assign', label: 'Assign the ticket', area: 'ticket' },
  { value: 'ticket.comment', label: 'Add a note or reply', area: 'ticket' },
  { value: 'ticket.add_label', label: 'Add a label', area: 'ticket' },
  { value: 'task.assign', label: 'Assign the task', area: 'task' },
  { value: 'task.set_priority', label: 'Set the task’s priority', area: 'task' },
  { value: 'task.comment', label: 'Add a comment', area: 'task' },
  { value: 'notify', label: 'Notify someone', area: 'any' },
]

const triggerLabel = (t: string) => TRIGGERS.find((x) => x.value === t)?.label ?? t
const opLabel = (o: string) => OPERATORS.find((x) => x.value === o)?.label ?? o
const actionLabel = (a: string) => ACTIONS.find((x) => x.value === a)?.label ?? a
const personName = (id: string | null) => (id ? (data.value.people.find((p) => p.id === id)?.name ?? 'someone removed') : 'nobody')
const fieldsOf = (t: AutomationTrigger) => data.value.fields[t] ?? {}
const labelName = (id: number) => data.value.labels.find((l) => l.id === id)?.name ?? 'a removed label'
function describeCondition(t: AutomationTrigger, c: AutomationCondition) {
  const f = fieldsOf(t)[c.field]
  let value = c.value ?? ''
  if (f?.kind === 'person') value = personName(value)
  if (c.field === 'projectId') value = data.value.projects.find((p) => String(p.id) === value)?.name ?? value
  if (f?.kind === 'label') value = labelName(Number(value))
  return `${f?.label ?? c.field} ${opLabel(c.op)}${OPERATORS.find((o) => o.value === c.op)?.needsValue ? ` “${value}”` : ''}`
}
function describeAction(a: AutomationAction) {
  switch (a.type) {
    case 'ticket.set_status':
      return `Set status to ${a.status}`
    case 'ticket.assign':
    case 'task.assign':
      return a.userId ? `Assign to ${personName(a.userId)}` : 'Unassign'
    case 'ticket.comment':
      return a.internal ? 'Add an internal note' : 'Reply'
    case 'ticket.add_label':
      return `Add the label ${labelName(a.labelId)}`
    case 'task.set_priority':
      return `Set priority to ${a.priority}`
    case 'task.comment':
      return 'Add a comment'
    case 'notify':
      return `Notify ${personName(a.userId)}`
  }
}

// --- editor ---------------------------------------------------------------------------------------------------------
interface Draft {
  name: string
  enabled: boolean
  trigger: AutomationTrigger
  conditions: AutomationCondition[]
  actions: (Partial<Record<string, unknown>> & { type: AutomationAction['type'] })[]
}
const editing = ref<AutomationDTO | null>(null)
const formOpen = ref(false)
const saving = ref(false)
const draft = ref<Draft>({ name: '', enabled: true, trigger: 'ticket.created', conditions: [], actions: [] })

function openCreate() {
  editing.value = null
  draft.value = { name: '', enabled: true, trigger: 'ticket.created', conditions: [], actions: [{ type: 'ticket.assign', userId: null }] }
  formOpen.value = true
}
function openEdit(a: AutomationDTO) {
  editing.value = a
  draft.value = { name: a.name, enabled: a.enabled, trigger: a.trigger, conditions: a.conditions.map((c) => ({ ...c })), actions: a.actions.map((x) => ({ ...x })) }
  formOpen.value = true
}

const area = computed(() => draft.value.trigger.split('.')[0] as 'ticket' | 'task')
const fieldItems = computed(() => Object.entries(fieldsOf(draft.value.trigger)).map(([value, f]) => ({ value, label: f.label })))
const opItems = computed(() => OPERATORS.filter((o) => o.value !== 'changed' || draft.value.trigger.endsWith('.updated')).map((o) => ({ value: o.value, label: o.label })))
const actionItems = computed(() => ACTIONS.filter((a) => a.area === 'any' || a.area === area.value).map((a) => ({ value: a.value, label: a.label })))
const peopleItems = computed(() => data.value.people.map((p) => ({ value: p.id, label: p.agent ? `${p.name} (agent)` : p.name })))
/** Select items can't have an empty value, so “nobody” has its own. */
const NOBODY = '__nobody__'
const assigneeItems = computed(() => [{ value: NOBODY, label: 'Nobody (unassign)' }, ...peopleItems.value])
const humanItems = computed(() => data.value.people.filter((p) => !p.agent).map((p) => ({ value: p.id, label: p.name })))
const valueItems = (field: string) => {
  const f = fieldsOf(draft.value.trigger)[field]
  if (field === 'projectId') return data.value.projects.map((p) => ({ value: String(p.id), label: p.name }))
  if (f?.kind === 'enum') return (f.options ?? []).map((o) => ({ value: o, label: o }))
  if (f?.kind === 'boolean') return [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]
  if (f?.kind === 'person') return humanItems.value
  if (f?.kind === 'label') return data.value.labels.map((l) => ({ value: String(l.id), label: l.name }))
  return null
}
const needsValue = (op: AutomationOperator) => OPERATORS.find((o) => o.value === op)?.needsValue ?? true

watch(
  () => draft.value.trigger,
  (now, before) => {
    if (!before || now === before) return
    // Fields and actions differ between tickets and tasks: drop what no longer applies.
    const fields = fieldsOf(now)
    draft.value.conditions = draft.value.conditions.filter((c) => fields[c.field] && (c.op !== 'changed' || now.endsWith('.updated')))
    const kept = draft.value.actions.filter((a) => a.type === 'notify' || a.type.startsWith(`${now.split('.')[0]}.`))
    draft.value.actions = kept.length ? kept : [{ type: now.startsWith('task') ? 'task.assign' : 'ticket.assign', userId: null }]
  },
)
function addCondition() {
  const first = fieldItems.value[0]?.value ?? 'title'
  draft.value.conditions.push({ field: first, op: 'equals', value: '' })
}
function setActionType(i: number, type: AutomationAction['type']) {
  const defaults: Record<AutomationAction['type'], Record<string, unknown>> = {
    'ticket.set_status': { status: 'Pending' },
    'ticket.assign': { userId: null },
    'ticket.comment': { body: '', internal: true },
    'ticket.add_label': { labelId: data.value.labels[0]?.id ?? 0 },
    'task.assign': { userId: null },
    'task.set_priority': { priority: 'high' },
    'task.comment': { body: '' },
    notify: { userId: humanItems.value[0]?.value ?? '', message: '' },
  }
  draft.value.actions[i] = { type, ...defaults[type] }
}

async function save() {
  saving.value = true
  const body = {
    ...draft.value,
    conditions: draft.value.conditions.map((c) => (needsValue(c.op) ? c : { field: c.field, op: c.op })),
    actions: draft.value.actions.map((a) => ('userId' in a && (a.userId === '' || a.userId === NOBODY) ? { ...a, userId: null } : a)),
  }
  try {
    await $fetch(editing.value ? `/api/settings/automations/${editing.value.id}` : '/api/settings/automations', { method: editing.value ? 'PUT' : 'POST', body })
    toast.add({ title: editing.value ? 'Automation saved' : 'Automation added', color: 'success' })
    formOpen.value = false
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
async function toggle(a: AutomationDTO, enabled: boolean) {
  try {
    await $fetch(`/api/settings/automations/${a.id}`, { method: 'PATCH', body: { enabled } })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
const deleting = ref<AutomationDTO | null>(null)
const deleteOpen = computed({ get: () => !!deleting.value, set: (v) => !v && (deleting.value = null) })
async function remove() {
  if (!deleting.value) return
  try {
    await $fetch(`/api/settings/automations/${deleting.value.id}`, { method: 'DELETE' })
    deleting.value = null
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 class="text-lg font-semibold text-highlighted">Automations</h2>
        <p class="text-sm text-muted">When something happens and the conditions hold, Tenzi does the actions by itself. History shows the automation’s name.</p>
      </div>
      <UButton icon="i-lucide-plus" label="Add automation" @click="openCreate" />
    </div>

    <UEmpty v-if="!data.automations.length" icon="i-lucide-workflow" title="No automations yet" description="For example: assign urgent tickets to the on-call person, or ask an agent to triage every new ticket." />

    <ul v-else class="space-y-3">
      <li v-for="a in data.automations" :key="a.id" class="rounded-lg border border-default p-4">
        <div class="flex items-start gap-3">
          <div class="min-w-0 flex-1 space-y-1">
            <p class="font-medium text-highlighted">{{ a.name }}</p>
            <p class="text-sm text-muted">
              <span class="text-default">When</span> {{ triggerLabel(a.trigger).toLowerCase() }}<template v-if="a.conditions.length">
                <span class="text-default"> and</span> {{ a.conditions.map((c) => describeCondition(a.trigger, c)).join(', and ') }}</template
              >
            </p>
            <p class="text-sm text-muted"><span class="text-default">Then</span> {{ a.actions.map(describeAction).join(', then ').toLowerCase() }}</p>
            <p class="text-xs text-dimmed">
              Ran {{ a.runCount }} {{ a.runCount === 1 ? 'time' : 'times' }}<template v-if="a.lastRunAt">, last <NuxtTime :datetime="a.lastRunAt" relative /></template>
            </p>
            <UAlert v-if="a.lastError" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="`Failed: ${a.lastError}`" class="mt-2" />
          </div>
          <USwitch :model-value="a.enabled" :aria-label="`${a.name} on`" @update:model-value="(v: boolean) => toggle(a, v)" />
          <UDropdownMenu
            :items="[
              { label: 'Edit', icon: 'i-lucide-pencil', onSelect: () => openEdit(a) },
              { label: 'Delete', icon: 'i-lucide-trash-2', color: 'error', onSelect: () => (deleting = a) },
            ]"
          >
            <UButton icon="i-lucide-ellipsis-vertical" color="neutral" variant="ghost" :aria-label="`Actions for ${a.name}`" />
          </UDropdownMenu>
        </div>
      </li>
    </ul>

    <UModal v-model:open="formOpen" :title="editing ? 'Edit automation' : 'Add automation'" :ui="{ content: 'sm:max-w-2xl' }">
      <template #body>
        <form id="automation-form" class="space-y-5" @submit.prevent="save">
          <UFormField label="Name" required>
            <UInput v-model="draft.name" placeholder="Urgent tickets to on-call" required class="w-full" maxlength="80" />
          </UFormField>
          <UFormField label="When">
            <USelect v-model="draft.trigger" :items="TRIGGERS" class="w-full" aria-label="When" />
          </UFormField>

          <fieldset class="space-y-2">
            <legend class="mb-1 text-sm font-medium text-default">Only if</legend>
            <p v-if="!draft.conditions.length" class="text-sm text-muted">Every time.</p>
            <div v-for="(c, i) in draft.conditions" :key="i" class="flex flex-wrap items-center gap-2">
              <USelect v-model="c.field" :items="fieldItems" class="w-40" :aria-label="`Condition ${i + 1} field`" />
              <USelect v-model="c.op" :items="opItems" class="w-40" :aria-label="`Condition ${i + 1} test`" />
              <template v-if="needsValue(c.op)">
                <USelect v-if="valueItems(c.field)" v-model="c.value" :items="valueItems(c.field)!" class="min-w-40 flex-1" :aria-label="`Condition ${i + 1} value`" />
                <UInput v-else v-model="c.value" class="min-w-40 flex-1" :aria-label="`Condition ${i + 1} value`" />
              </template>
              <UButton icon="i-lucide-x" color="neutral" variant="ghost" :aria-label="`Remove condition ${i + 1}`" @click="draft.conditions.splice(i, 1)" />
            </div>
            <UButton v-if="draft.conditions.length < 10" icon="i-lucide-plus" label="Add condition" size="sm" color="neutral" variant="outline" @click="addCondition" />
          </fieldset>

          <fieldset class="space-y-3">
            <legend class="mb-1 text-sm font-medium text-default">Then</legend>
            <div v-for="(a, i) in draft.actions" :key="i" class="space-y-2 rounded-md border border-default p-3">
              <div class="flex items-center gap-2">
                <USelect :model-value="a.type" :items="actionItems" class="flex-1" :aria-label="`Action ${i + 1}`" @update:model-value="(v) => setActionType(i, v as AutomationAction['type'])" />
                <UButton v-if="draft.actions.length > 1" icon="i-lucide-x" color="neutral" variant="ghost" :aria-label="`Remove action ${i + 1}`" @click="draft.actions.splice(i, 1)" />
              </div>
              <USelect v-if="a.type === 'ticket.set_status'" v-model="(a.status as TicketStatus)" :items="[...TICKET_STATUSES]" class="w-full" aria-label="Status" />
              <USelect
                v-if="a.type === 'ticket.add_label'"
                :model-value="String(a.labelId ?? '')"
                :items="data.labels.map((l) => ({ value: String(l.id), label: l.name }))"
                class="w-full"
                aria-label="Label"
                @update:model-value="(v) => (a.labelId = Number(v))"
              />
              <USelect v-if="a.type === 'task.set_priority'" v-model="(a.priority as TaskPriorityLevel)" :items="[...TASK_PRIORITIES]" class="w-full" aria-label="Priority" />
              <USelect
                v-if="a.type === 'ticket.assign' || a.type === 'task.assign'"
                :model-value="(a.userId as string | null) ?? NOBODY"
                :items="assigneeItems"
                class="w-full"
                aria-label="Assignee"
                @update:model-value="(v) => (a.userId = v === NOBODY ? null : v)"
              />
              <template v-if="a.type === 'notify'">
                <USelect v-model="(a.userId as string)" :items="humanItems" class="w-full" aria-label="Person to notify" />
                <UInput v-model="(a.message as string)" placeholder="Message" maxlength="300" class="w-full" aria-label="Message" />
              </template>
              <template v-if="a.type === 'ticket.comment' || a.type === 'task.comment'">
                <UTextarea v-model="(a.body as string)" :rows="3" placeholder="Markdown" class="w-full" aria-label="Text" />
                <UCheckbox v-if="a.type === 'ticket.comment'" v-model="(a.internal as boolean)" label="Internal note (only the team sees it)" />
              </template>
            </div>
            <UButton v-if="draft.actions.length < 10" icon="i-lucide-plus" label="Add action" size="sm" color="neutral" variant="outline" @click="draft.actions.push({ type: 'notify', userId: humanItems[0]?.value ?? '', message: '' })" />
          </fieldset>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="formOpen = false" />
          <UButton type="submit" form="automation-form" :label="editing ? 'Save' : 'Add automation'" :loading="saving" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="deleteOpen" title="Delete automation?" :description="deleting ? `“${deleting.name}” stops running. What it already did stays.` : undefined">
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="deleting = null" />
          <UButton label="Delete" color="error" @click="remove" />
        </div>
      </template>
    </UModal>
  </div>
</template>
