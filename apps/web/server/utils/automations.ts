import type { H3Event } from 'h3'
import { and, eq, sql } from 'drizzle-orm'
import { ulid } from 'ulid'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * Automations (rfcs/0001-apps-platform.md, phase 7). When an event is recorded (server/utils/events.ts), enabled rules
 * for its type check their conditions against the event's data and run their actions in order.
 *
 * Actions go through `/api/v1` in-process, as the hidden "Automations" account, so every permission check, realtime
 * update, notification and webhook works as for anyone else; history shows the automation's name. Events caused by an
 * automation never start automations, so rules can't set each other off.
 */
const log = useLogger('automations')
const AUTOMATIONS_BOT = 'automations'
const MAX_ACTIONS = 10

// --- what a rule can check ------------------------------------------------------------------------------------------

/** The fields a condition can look at, per trigger. Keys are paths into the event's data. */
export const AUTOMATION_FIELDS: Record<AutomationTrigger, Record<string, { label: string; kind: 'text' | 'enum' | 'person' | 'boolean' | 'label'; options?: readonly string[] }>> = {
  'ticket.created': ticketFields(),
  'ticket.updated': ticketFields(),
  'ticket.comment.created': {
    body: { label: 'Text', kind: 'text' },
    internal: { label: 'Internal note', kind: 'boolean' },
    authorIsInternal: { label: 'Written by the team', kind: 'boolean' },
    authorId: { label: 'Author', kind: 'person' },
  },
  'task.created': taskFields(),
  'task.updated': taskFields(),
  'task.comment.created': { body: { label: 'Text', kind: 'text' }, authorId: { label: 'Author', kind: 'person' } },
}
function ticketFields() {
  return {
    title: { label: 'Title', kind: 'text' as const },
    info: { label: 'Description', kind: 'text' as const },
    status: { label: 'Status', kind: 'enum' as const, options: TICKET_STATUSES },
    urgency: { label: 'Urgency', kind: 'enum' as const, options: TICKET_URGENCIES },
    visibility: { label: 'Visibility', kind: 'enum' as const, options: ['private', 'public'] },
    assigneeId: { label: 'Assignee', kind: 'person' as const },
    labelIds: { label: 'Labels', kind: 'label' as const },
  }
}
function taskFields() {
  return {
    title: { label: 'Title', kind: 'text' as const },
    priority: { label: 'Priority', kind: 'enum' as const, options: TASK_PRIORITIES },
    assigneeId: { label: 'Assignee', kind: 'person' as const },
    projectId: { label: 'Project', kind: 'text' as const },
    completedAt: { label: 'Completed', kind: 'text' as const },
    labelIds: { label: 'Labels', kind: 'label' as const },
  }
}

// --- input ---------------------------------------------------------------------------------------------------------

const userId = z.string().min(1).max(64)
const actionShape = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ticket.set_status'), status: z.enum(TICKET_STATUSES) }),
  z.object({ type: z.literal('ticket.assign'), userId: userId.nullable() }),
  z.object({ type: z.literal('ticket.comment'), body: z.string().trim().min(1).max(10_000), internal: z.boolean().default(true) }),
  z.object({ type: z.literal('ticket.add_label'), labelId: z.number().int().positive() }),
  z.object({ type: z.literal('task.assign'), userId: userId.nullable() }),
  z.object({ type: z.literal('task.set_priority'), priority: z.enum(TASK_PRIORITIES) }),
  z.object({ type: z.literal('task.comment'), body: z.string().trim().min(1).max(10_000) }),
  z.object({ type: z.literal('notify'), userId, message: z.string().trim().min(1).max(300) }),
])
const conditionShape = z.object({ field: z.string().min(1).max(40), op: z.enum(AUTOMATION_OPERATORS), value: z.string().max(500).optional() })

export const automationBody = z
  .object({
    name: z.string().trim().min(1).max(80),
    enabled: z.boolean().default(true),
    trigger: z.enum(AUTOMATION_TRIGGERS),
    conditions: z.array(conditionShape).max(10).default([]),
    actions: z.array(actionShape).min(1).max(MAX_ACTIONS),
  })
  .superRefine((rule, ctx) => {
    const fields = AUTOMATION_FIELDS[rule.trigger]
    rule.conditions.forEach((c, i) => {
      if (!fields[c.field]) ctx.addIssue({ code: 'custom', path: ['conditions', i, 'field'], message: `“${c.field}” can’t be checked on ${rule.trigger}` })
      if (c.op === 'changed' && !rule.trigger.endsWith('.updated')) ctx.addIssue({ code: 'custom', path: ['conditions', i, 'op'], message: '“Changed” only works with updates' })
      if (!['is_set', 'is_not_set', 'changed'].includes(c.op) && c.value === undefined) ctx.addIssue({ code: 'custom', path: ['conditions', i, 'value'], message: 'Give a value' })
    })
    const area = rule.trigger.split('.')[0]
    rule.actions.forEach((a, i) => {
      if (a.type !== 'notify' && !a.type.startsWith(`${area}.`)) ctx.addIssue({ code: 'custom', path: ['actions', i, 'type'], message: `A ${area} event can’t do ${a.type}` })
    })
  })
export const automationPatch = z.object({ enabled: z.boolean() })
export const automationParams = z.object({ id: z.string().regex(/^au_[0-9a-z]{26}$/) })

export function toAutomationDTO(row: typeof schema.automations.$inferSelect): AutomationDTO {
  return {
    id: row.id,
    name: row.name,
    enabled: row.enabled,
    trigger: row.trigger as AutomationTrigger,
    conditions: row.conditions,
    actions: row.actions,
    runCount: row.runCount,
    lastRunAt: row.lastRunAt,
    lastError: row.lastError,
    lastErrorAt: row.lastErrorAt,
    createdAt: row.createdAt,
  }
}

/** Assignees and people to notify must be admins or members (or an assignable agent, which the API checks). */
export async function checkAutomationPeople(actions: AutomationAction[]) {
  for (const a of actions) {
    const id = 'userId' in a ? a.userId : null
    if (!id) continue
    const user = await db.query.users.findFirst({ where: eq(schema.users.id, id), columns: { role: true, isGuest: true, botAppId: true } })
    if (!user || user.isGuest || !STAFF_ROLES.includes(user.role as (typeof STAFF_ROLES)[number])) throw createError({ status: 400, message: 'Choose an admin or member' })
    if (a.type === 'notify' && user.botAppId) throw createError({ status: 400, message: 'Apps can’t be notified' })
  }
}

// --- the engine ----------------------------------------------------------------------------------------------------

/** The hidden account automations act as. Never listed, can't sign in. */
async function automationsUser() {
  return hiddenAccount(AUTOMATIONS_BOT, 'Automations')
}

/** Hidden accounts Ticketer acts as (Automations, AI): role member, never listed, can't sign in. */
export async function hiddenAccount(key: 'automations' | 'ai', name: string) {
  const found = await db.query.users.findFirst({ where: eq(schema.users.botAppId, key) })
  if (found) return found
  const [user] = await db
    .insert(schema.users)
    .values({ id: ulid(), name, role: 'member', isGuest: false, botAppId: key, emailNotifications: false, taskReminders: false })
    .returning()
  return user!
}

/** The automation running in this (in-process) request, if any: set through localFetch's context, never from outside. */
export interface AutomationContext {
  ruleId: string
  ruleName: string
  userId: string
  /** Who acts: an automation rule (the default) or AI triage. */
  kind?: 'automation' | 'ai'
}

function matches(condition: AutomationCondition, data: Record<string, unknown>, changes: Record<string, unknown> | null) {
  const raw = data[condition.field]
  // Lists (label ids): "is" and "contains" mean the list has the value.
  if (Array.isArray(raw)) {
    const has = raw.map(String).includes((condition.value ?? '').trim())
    switch (condition.op) {
      case 'equals':
      case 'contains':
        return has
      case 'not_equals':
      case 'not_contains':
        return !has
      case 'is_set':
        return raw.length > 0
      case 'is_not_set':
        return raw.length === 0
      case 'changed':
        return !!changes && condition.field in changes
    }
  }
  const value = raw === null || raw === undefined ? '' : String(raw)
  const want = (condition.value ?? '').trim()
  switch (condition.op) {
    case 'equals':
      return value.toLowerCase() === want.toLowerCase()
    case 'not_equals':
      return value.toLowerCase() !== want.toLowerCase()
    case 'contains':
      return value.toLowerCase().includes(want.toLowerCase())
    case 'not_contains':
      return !value.toLowerCase().includes(want.toLowerCase())
    case 'is_set':
      return value !== '' && value !== 'false'
    case 'is_not_set':
      return value === '' || value === 'false'
    case 'changed':
      return !!changes && condition.field in changes
  }
}

/** The ticket or task an event is about. */
function subjectOf(type: string, data: Record<string, unknown>): { ticketId?: number; taskId?: number } {
  if (type === 'ticket.comment.created') return { ticketId: Number(data.ticketId) }
  if (type === 'task.comment.created') return { taskId: Number(data.taskId) }
  if (type.startsWith('ticket.')) return { ticketId: Number(data.id) }
  if (type.startsWith('task.')) return { taskId: Number(data.id) }
  return {}
}

export async function callApiAs(event: H3Event, auth: AutomationContext, method: string, path: string, body: unknown) {
  const cf = event.context.cloudflare as { context?: { waitUntil(p: Promise<unknown>): void } } | undefined
  const response = await useNitroApp().localFetch(sitePath(`/api/v1${path}`), {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    // Nitro copies `_platform`'s keys into the inner request's context; nothing from outside can set them.
    context: { waitUntil: cf?.context ? (p: Promise<unknown>) => cf.context!.waitUntil(p) : undefined, _platform: { cloudflare: event.context.cloudflare, automation: auth } },
  } as RequestInit)
  if (!response.ok) {
    const result = (await response.json().catch(() => null)) as { message?: string } | null
    throw new Error(result?.message ?? `${method} ${path} answered ${response.status}`)
  }
}

async function runAction(event: H3Event, auth: AutomationContext, action: AutomationAction, subject: { ticketId?: number; taskId?: number }, link: string | undefined) {
  const { ticketId, taskId } = subject
  switch (action.type) {
    case 'ticket.set_status':
      return callApiAs(event, auth, 'PATCH', `/tickets/${ticketId}`, { status: action.status })
    case 'ticket.assign':
      return callApiAs(event, auth, 'PATCH', `/tickets/${ticketId}`, { assigneeId: action.userId })
    case 'ticket.comment':
      return callApiAs(event, auth, 'POST', `/tickets/${ticketId}/comments`, { body: action.body, internal: action.internal })
    case 'ticket.add_label': {
      const current = (await ticketLabelIds([ticketId!])).get(ticketId!) ?? []
      if (current.includes(action.labelId)) return
      return callApiAs(event, auth, 'PATCH', `/tickets/${ticketId}`, { labelIds: [...current, action.labelId] })
    }
    case 'task.assign':
      return callApiAs(event, auth, 'PATCH', `/tasks/${taskId}`, { assigneeId: action.userId })
    case 'task.set_priority':
      return callApiAs(event, auth, 'PATCH', `/tasks/${taskId}`, { priority: action.priority })
    case 'task.comment':
      return callApiAs(event, auth, 'POST', `/tasks/${taskId}/comments`, { body: action.body })
    case 'notify':
      return notify(event, action.userId, { type: 'automation', message: action.message, link })
  }
}

/** Runs the automations for a recorded event. Never throws: a failing rule records its error and the rest go on. */
export async function runAutomations(event: H3Event, row: EventRow) {
  if (row.actorType === 'automation' || !(AUTOMATION_TRIGGERS as readonly string[]).includes(row.type)) return
  const rules = await db.select().from(schema.automations).where(and(eq(schema.automations.enabled, true), eq(schema.automations.trigger, row.type)))
  if (!rules.length) return
  const data = row.data as Record<string, unknown>
  const subject = subjectOf(row.type, data)
  if (!subject.ticketId && !subject.taskId) return
  const link = subject.ticketId ? `/tickets/${subject.ticketId}` : undefined
  const user = await automationsUser()
  for (const rule of rules) {
    if (!rule.conditions.every((c) => matches(c, data, row.changes))) continue
    const auth: AutomationContext = { ruleId: rule.id, ruleName: rule.name, userId: user.id }
    try {
      for (const action of rule.actions) await runAction(event, auth, action, subject, link)
      await db.update(schema.automations).set({ runCount: sql`${schema.automations.runCount} + 1`, lastRunAt: new Date() }).where(eq(schema.automations.id, rule.id))
      log.info('automation ran', { rule: rule.id, event: row.id })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log.warn('automation failed', { rule: rule.id, event: row.id, error: message })
      await db.update(schema.automations).set({ lastError: message.slice(0, 500), lastErrorAt: new Date(), lastRunAt: new Date() }).where(eq(schema.automations.id, rule.id))
    }
  }
}

/** For authenticateToken: an in-process call made by an automation acts as the Automations account. */
export async function authenticateAutomation(event: H3Event, auth: AutomationContext) {
  const owner = await db.query.users.findFirst({ where: and(eq(schema.users.id, auth.userId), eq(schema.users.botAppId, auth.kind === 'ai' ? 'ai' : AUTOMATIONS_BOT)) })
  if (!owner) throw apiError(401, 'invalid_token', 'The account is missing')
  const user = { ...toPublicUser(owner), name: auth.ruleName }
  event.context.apiUser = user
  // Automations can do what a member can, through the scopes; admins chose each action.
  event.context.apiScopes = new Set<string>(API_SCOPES)
  event.context.apiTokenId = null
  event.context.apiAppId = null
  setEventActor(event, { type: auth.kind ?? 'automation', id: auth.ruleId, name: auth.ruleName })
  return { user, scopes: [...API_SCOPES] as ApiScope[], tokenId: `${auth.kind ?? 'automation'}:${auth.ruleId}` }
}
