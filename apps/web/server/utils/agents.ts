import type { H3Event } from 'h3'
import { and, asc, desc, eq, inArray, notInArray, sql } from 'drizzle-orm'
import { ulid } from 'ulid'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * Agents (rfcs/0001-apps-platform.md, phase 6), on the model Linear and Plane use. An app whose manifest says
 * `bot.assignable` or `bot.mentionable` can be assigned a ticket or task, or @mentioned in a comment. That starts an
 * agent session; the app hears `agent.session.created` on its webhook (and `agent.session.prompted` for follow-ups),
 * and answers with activities: thoughts and actions (shown in the session), questions and responses (also posted as
 * comments, as the app). People see the session on the ticket or task.
 */
const log = useLogger('agents')

type SessionRow = typeof schema.agentSessions.$inferSelect
type Subject = { type: 'ticket' | 'task'; id: number }

const OPEN_STATES = ['pending', 'active', 'awaiting_input'] as const

/** Enabled apps that can be assigned or mentioned, by their bot account. */
export async function agentBots() {
  const apps = await db.select().from(schema.apps).where(eq(schema.apps.enabled, true))
  const bots = new Map<string, { app: AppRow; assignable: boolean; mentionable: boolean }>()
  for (const app of apps) {
    const bot = (app.manifest as AppManifest).bot
    if (app.botUserId && (bot?.assignable || bot?.mentionable)) bots.set(app.botUserId, { app, assignable: !!bot.assignable, mentionable: !!bot.mentionable })
  }
  return bots
}

/** Agent bot accounts that can be assigned or mentioned, as people for the pickers, marked with `agent`. */
export async function agentUsers(kind: 'assignable' | 'mentionable' | 'any' = 'any'): Promise<(PublicUser & { agent: { assignable: boolean; mentionable: boolean } })[]> {
  const bots = [...(await agentBots()).entries()].filter(([, b]) => kind === 'any' || b[kind])
  if (!bots.length) return []
  const rows = await db.select().from(schema.users).where(inList(schema.users.id, bots.map(([id]) => id)))
  const flags = new Map(bots)
  return rows.map((u) => ({ ...toPublicUser(u), email: null, agent: { assignable: flags.get(u.id)!.assignable, mentionable: flags.get(u.id)!.mentionable } }))
}

/** Bots may only be assigned work if their app says so. */
export async function ensureAgentAssignable(userId: string | null | undefined) {
  if (!userId) return
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, userId), columns: { botAppId: true } })
  if (!user?.botAppId) return
  if (!(await agentBots()).get(userId)?.assignable) throw createError({ status: 400, message: 'This app can’t be assigned work' })
}

export function toSessionDTO(row: SessionRow, appName: string | null, activities: (typeof schema.agentActivities.$inferSelect & { authorName?: string | null })[] = []): AgentSessionDTO {
  return {
    id: row.id,
    app: { id: row.appId, name: appName },
    subject: { type: row.subjectType, id: row.subjectId },
    trigger: row.trigger,
    state: row.state,
    externalUrl: row.externalUrl,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    activities: activities.map((a) => ({ id: a.id, type: a.type, body: a.body, authorName: a.authorName ?? null, commentId: a.commentId, createdAt: a.createdAt })),
  }
}

async function loadSessionDTO(id: string) {
  const row = await db.query.agentSessions.findFirst({ where: eq(schema.agentSessions.id, id) })
  if (!row) throw createError({ status: 404, message: 'Agent session not found' })
  const app = await db.query.apps.findFirst({ where: eq(schema.apps.id, row.appId), columns: { name: true } })
  const activities = await db
    .select({ activity: schema.agentActivities, authorName: sql<string | null>`coalesce(${schema.users.displayName}, ${schema.users.name})` })
    .from(schema.agentActivities)
    .leftJoin(schema.users, eq(schema.users.id, schema.agentActivities.authorId))
    .where(eq(schema.agentActivities.sessionId, id))
    .orderBy(asc(schema.agentActivities.id))
  return { row, dto: toSessionDTO(row, app?.name ?? null, activities.map((a) => ({ ...a.activity, authorName: a.authorName }))) }
}

/** Sessions on a ticket or task, newest first, for the page. */
export async function sessionsFor(subject: Subject) {
  const rows = await db
    .select({ id: schema.agentSessions.id })
    .from(schema.agentSessions)
    .where(and(eq(schema.agentSessions.subjectType, subject.type), eq(schema.agentSessions.subjectId, subject.id)))
    .orderBy(desc(schema.agentSessions.createdAt))
    .limit(20)
  return Promise.all(rows.map(async (r) => (await loadSessionDTO(r.id)).dto))
}

function announce(event: H3Event, dto: AgentSessionDTO) {
  publish(event, channels.members, { type: 'agent.session.updated', body: dto })
}

async function emit(event: H3Event, type: 'agent.session.created' | 'agent.session.prompted', row: SessionRow, by: { id: string; name: string }, prompt: string | null, internal = false) {
  // Text from an internal note reaches only apps allowed to read notes; others are told there is one to look at.
  const app = internal && prompt ? await db.query.apps.findFirst({ where: eq(schema.apps.id, row.appId), columns: { scopes: true } }) : null
  const hidden = !!app && !app.scopes.includes('notes:read')
  await recordEvent(event, type, { type: 'agent.session', id: row.id }, {
    appId: row.appId,
    session: { id: row.id, state: row.state, trigger: row.trigger },
    subject: { type: row.subjectType, id: row.subjectId },
    prompt: hidden ? null : prompt,
    promptHidden: hidden,
    from: { id: by.id, name: by.name },
  })
}

/**
 * Starts (or prompts) agent sessions for the bots among `userIds`: called when a ticket or task is assigned, and for
 * the people @mentioned in a comment. A bot with an open session on the subject gets a prompt instead of a new one.
 */
export async function startAgentSessions(event: H3Event, input: { subject: Subject; userIds: (string | null | undefined)[]; trigger: 'assigned' | 'mentioned'; by: { id: string; name: string }; prompt?: string | null; internal?: boolean }) {
  const ids = [...new Set(input.userIds.filter((id): id is string => !!id))]
  if (!ids.length) return
  const bots = await agentBots()
  for (const id of ids) {
    const bot = bots.get(id)
    if (!bot || (input.trigger === 'assigned' ? !bot.assignable : !bot.mentionable)) continue
    const [open] = await db
      .select()
      .from(schema.agentSessions)
      .where(and(eq(schema.agentSessions.appId, bot.app.id), eq(schema.agentSessions.subjectType, input.subject.type), eq(schema.agentSessions.subjectId, input.subject.id), inArray(schema.agentSessions.state, [...OPEN_STATES])))
      .limit(1)
    if (open) {
      await addPrompt(event, open, input.by, input.prompt ?? `${input.by.name} ${input.trigger === 'assigned' ? 'assigned this to you again' : 'mentioned you'}`, !!input.internal)
      continue
    }
    const [row] = await db
      .insert(schema.agentSessions)
      .values({ id: `as_${ulid().toLowerCase()}`, appId: bot.app.id, subjectType: input.subject.type, subjectId: input.subject.id, trigger: input.trigger, triggeredById: input.by.id })
      .returning()
    if (input.prompt) await db.insert(schema.agentActivities).values({ sessionId: row!.id, type: 'prompt', body: input.prompt, authorId: input.by.id })
    log.info('agent session started', { session: row!.id, app: bot.app.id, subject: input.subject, trigger: input.trigger })
    await emit(event, 'agent.session.created', row!, input.by, input.prompt ?? null, !!input.internal)
    announce(event, (await loadSessionDTO(row!.id)).dto)
  }
}

async function addPrompt(event: H3Event, row: SessionRow, by: { id: string; name: string }, body: string, internal = false) {
  await db.insert(schema.agentActivities).values({ sessionId: row.id, type: 'prompt', body, authorId: by.id })
  await db.update(schema.agentSessions).set({ updatedAt: new Date() }).where(eq(schema.agentSessions.id, row.id))
  await emit(event, 'agent.session.prompted', row, by, body, internal)
  announce(event, (await loadSessionDTO(row.id)).dto)
}

/** A person commented on a ticket or task: agents waiting for an answer there get it as a prompt. */
export async function promptWaitingAgents(event: H3Event, subject: Subject, by: { id: string; name: string }, body: string, skipBots: string[] = [], internal = false) {
  if (!body.trim()) return
  const waiting = await db
    .select()
    .from(schema.agentSessions)
    .where(and(eq(schema.agentSessions.subjectType, subject.type), eq(schema.agentSessions.subjectId, subject.id), eq(schema.agentSessions.state, 'awaiting_input')))
  for (const row of waiting) {
    // An agent's own comments don't prompt itself; nor do comments that already mentioned it.
    const app = await db.query.apps.findFirst({ where: eq(schema.apps.id, row.appId), columns: { botUserId: true } })
    if (!app || app.botUserId === by.id || (app.botUserId && skipBots.includes(app.botUserId))) continue
    await addPrompt(event, row, by, body, internal)
  }
}

// --- the app's side ------------------------------------------------------------------------------------------------

export const sessionParams = z.object({ id: z.string().regex(/^as_[0-9a-z]{26}$/) })

export const activityBody = z.object({
  type: z.enum(['thought', 'action', 'elicitation', 'response', 'error']),
  body: z.string().trim().min(1).max(10_000),
  /** Ticket responses and questions are internal notes unless this is false (then the reporter sees them). */
  internal: z.boolean().default(true),
})

export const sessionPatchBody = z.object({
  state: z.enum(['active', 'complete']).optional(),
  externalUrl: z.string().url().max(2000).refine((u) => u.startsWith('https://'), 'Use an https:// address').nullable().optional(),
})

/** The session, if it belongs to the app calling. */
export async function sessionForApp(event: H3Event, id: string) {
  const appId = event.context.apiAppId as string | null | undefined
  if (!appId) throw apiError(403, 'app_only', 'Only the app the session belongs to can do this, with its own token')
  const { row, dto } = await loadSessionDTO(id)
  if (row.appId !== appId) throw apiError(404, 'not_found', 'Agent session not found')
  return { row, dto }
}

const NEXT_STATE: Record<z.output<typeof activityBody>['type'], SessionRow['state']> = {
  thought: 'active',
  action: 'active',
  elicitation: 'awaiting_input',
  response: 'complete',
  error: 'error',
}

/** Records an activity. Questions and responses are posted as comments by the app, through the API. */
export async function addActivity(event: H3Event, row: SessionRow, input: z.output<typeof activityBody>) {
  let commentId: number | null = null
  if (input.type === 'response' || input.type === 'elicitation') {
    const path = row.subjectType === 'ticket' ? `/api/v1/tickets/${row.subjectId}/comments` : `/api/v1/tasks/${row.subjectId}/comments`
    const cf = event.context.cloudflare as { context?: { waitUntil(p: Promise<unknown>): void } } | undefined
    const response = await useNitroApp().localFetch(sitePath(path), {
      method: 'POST',
      headers: { authorization: getRequestHeader(event, 'authorization') ?? '', 'content-type': 'application/json' },
      body: JSON.stringify(row.subjectType === 'ticket' ? { body: input.body, internal: input.internal } : { body: input.body }),
      context: { waitUntil: cf?.context ? (p: Promise<unknown>) => cf.context!.waitUntil(p) : undefined, _platform: { cloudflare: event.context.cloudflare } },
    } as RequestInit)
    const result = (await response.json().catch(() => null)) as { id?: number; message?: string } | null
    if (!response.ok) throw createError({ status: response.status, message: `Couldn't post the ${input.type === 'response' ? 'response' : 'question'} as a comment: ${result?.message ?? response.statusText}` })
    commentId = result?.id ?? null
  }
  await db.insert(schema.agentActivities).values({ sessionId: row.id, type: input.type, body: input.body, authorId: (event.context.apiUser as PublicUser | undefined)?.id ?? null, commentId })
  await db.update(schema.agentSessions).set({ state: NEXT_STATE[input.type], updatedAt: new Date() }).where(eq(schema.agentSessions.id, row.id))
  const { dto } = await loadSessionDTO(row.id)
  announce(event, dto)
  return dto
}

export async function updateAgentSession(event: H3Event, row: SessionRow, input: z.output<typeof sessionPatchBody>) {
  await db
    .update(schema.agentSessions)
    .set({ ...(input.state ? { state: input.state } : {}), ...(input.externalUrl !== undefined ? { externalUrl: input.externalUrl } : {}), updatedAt: new Date() })
    .where(eq(schema.agentSessions.id, row.id))
  const { dto } = await loadSessionDTO(row.id)
  announce(event, dto)
  return dto
}

/** Open sessions of an uninstalled or turned-off app end with an error, so nobody waits on them. */
export async function endAppSessions(appId: string) {
  await db
    .update(schema.agentSessions)
    .set({ state: 'error', updatedAt: new Date() })
    .where(and(eq(schema.agentSessions.appId, appId), notInArray(schema.agentSessions.state, ['complete', 'error'])))
}

/** A person stops a session. The app is told, so it can stop working. */
export async function stopSession(event: H3Event, id: string, by: { id: string; name: string }) {
  const { row } = await loadSessionDTO(id)
  if (row.state === 'complete' || row.state === 'error') return (await loadSessionDTO(id)).dto
  await db.insert(schema.agentActivities).values({ sessionId: row.id, type: 'error', body: `Stopped by ${by.name}`, authorId: by.id })
  await db.update(schema.agentSessions).set({ state: 'error', updatedAt: new Date() }).where(eq(schema.agentSessions.id, row.id))
  await recordEvent(event, 'agent.session.stopped', { type: 'agent.session', id: row.id }, { appId: row.appId, session: { id: row.id, state: 'error', trigger: row.trigger }, subject: { type: row.subjectType, id: row.subjectId }, prompt: null, from: { id: by.id, name: by.name } })
  const { dto } = await loadSessionDTO(row.id)
  announce(event, dto)
  return dto
}
