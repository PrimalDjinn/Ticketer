import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { ulid } from 'ulid'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * UI extensions (rfcs/0001-apps-platform.md, phase 5). Apps declare actions (menu items) and panels (sidebar cards) on
 * tickets, tasks and support chats. When someone opens a page or picks an action, Ticketer POSTs a signed request to the
 * app's interactions URL (Standard Webhooks signature, the app's signing secret) and renders the JSON card it answers
 * with its own components. App code never runs in Ticketer's pages.
 */
const log = useLogger('extensions')
const TIMEOUT_MS = 5000
const MAX_RESPONSE = 32_000

const httpUrl = z.string().max(2000).url().refine((u) => /^https?:\/\//i.test(u))
const httpsUrl = z.string().max(2000).url().refine((u) => u.startsWith('https://'))
const text = (max: number) => z.string().max(max)

/** Card v1: a small, versioned set of blocks. Unknown block types are dropped, so apps can send newer ones safely. */
const block = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), markdown: text(4000) }),
  z.object({ type: z.literal('fields'), items: z.array(z.object({ label: text(80), value: text(500) })).max(20) }),
  z.object({
    type: z.literal('list'),
    items: z.array(z.object({ title: text(200), subtitle: text(300).optional(), url: httpUrl.optional(), status: text(40).optional() })).max(30),
  }),
  z.object({ type: z.literal('badge'), label: text(40), color: z.enum(['neutral', 'primary', 'success', 'warning', 'error', 'info']).default('neutral') }),
  z.object({ type: z.literal('divider') }),
  z.object({ type: z.literal('image'), url: httpsUrl, alt: text(200).default('') }),
  z.object({
    type: z.literal('actions'),
    items: z.array(z.object({ label: text(40), action: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,59}$/i), style: z.enum(['primary', 'neutral', 'danger']).default('neutral') })).max(5),
  }),
  z.object({ type: z.literal('input'), name: z.string().regex(/^[a-z0-9_]{1,40}$/i), label: text(80), placeholder: text(120).optional(), value: text(500).optional() }),
  z.object({ type: z.literal('textarea'), name: z.string().regex(/^[a-z0-9_]{1,40}$/i), label: text(80), placeholder: text(120).optional(), value: text(4000).optional() }),
  z.object({
    type: z.literal('select'),
    name: z.string().regex(/^[a-z0-9_]{1,40}$/i),
    label: text(80),
    options: z.array(z.object({ label: text(80), value: text(200) })).min(1).max(50),
    value: text(200).optional(),
  }),
  z.object({ type: z.literal('checkbox'), name: z.string().regex(/^[a-z0-9_]{1,40}$/i), label: text(120), value: z.boolean().default(false) }),
])
type Block = z.output<typeof block>

export const cardShape = z.object({
  cardVersion: z.literal(1).default(1),
  title: text(80).optional(),
  blocks: z.array(z.unknown()).max(50).default([]),
})
export type CardDTO = { title?: string; blocks: Block[] }

/** Keeps the blocks Ticketer understands, drops the rest. */
function toCard(value: unknown): CardDTO | null {
  const card = cardShape.safeParse(value)
  if (!card.success) return null
  const blocks = card.data.blocks.flatMap((b) => {
    const parsed = block.safeParse(b)
    return parsed.success ? [parsed.data] : []
  })
  return { title: card.data.title, blocks }
}

const responseShape = z.object({
  card: z.unknown().optional(),
  toast: z.object({ title: text(120), description: text(300).optional(), color: z.enum(['success', 'error', 'warning', 'info', 'neutral']).default('success') }).optional(),
  openUrl: httpsUrl.optional(),
  /** Ask Ticketer to reload the page's data (after the app changed something through the API). */
  refresh: z.boolean().optional(),
})

export type InteractionResult = { card: CardDTO | null; toast: z.output<typeof responseShape>['toast'] | null; openUrl: string | null; refresh: boolean }

export type ExtensionSubject = 'ticket' | 'task' | 'conversation'

export interface ExtensionDTO {
  appId: string
  appName: string
  iconUrl: string | null
  type: 'action' | 'panel'
  key: string
  label: string
}

/** The extensions enabled apps declare for this kind of page. */
export async function extensionsFor(subject: ExtensionSubject): Promise<ExtensionDTO[]> {
  const apps = await db.select().from(schema.apps).where(eq(schema.apps.enabled, true))
  return apps.flatMap((app) => {
    if (!app.interactionsUrl) return []
    const manifest = app.manifest as AppManifest
    return (manifest.extensions ?? [])
      .filter((x) => x.type.startsWith(`${subject}.`))
      .map((x) => ({ appId: app.id, appName: app.name, iconUrl: app.iconUrl, type: x.type.endsWith('.panel') ? ('panel' as const) : ('action' as const), key: x.key, label: x.label }))
  })
}

export const interactionBody = z.object({
  appId: z.string().max(40),
  key: z.string().max(40),
  /** `panel`: load a panel. `action`: the menu item was picked. `button`: a button in a card. `submit`: a card's form. */
  type: z.enum(['panel', 'action', 'button', 'submit']),
  subject: z.object({ type: z.enum(['ticket', 'task', 'conversation']), id: z.coerce.number().int().positive() }),
  action: z.string().max(60).optional(),
  values: z.record(z.string().max(40), z.union([z.string().max(4000), z.boolean()])).optional(),
})

/** Sends a signed interaction request to the app and validates its answer. */
export async function interact(event: H3Event, user: { id: string; name: string }, input: z.output<typeof interactionBody>): Promise<InteractionResult> {
  const app = await db.query.apps.findFirst({ where: eq(schema.apps.id, input.appId) })
  const manifest = app?.manifest as AppManifest | undefined
  const extension = manifest?.extensions?.find((x) => x.key === input.key && x.type.startsWith(`${input.subject.type}.`))
  if (!app?.enabled || !app.interactionsUrl || !extension) throw createError({ status: 404, message: 'This app action is not available' })
  const problem = await webhookUrlProblem(app.interactionsUrl)
  if (problem) throw createError({ status: 502, message: `${app.name}: ${problem}` })
  const secret = await decryptSecret(app.signingSecret)
  if (!secret) throw createError({ status: 500, message: `${app.name}'s signing secret can't be read. An admin can create a new one in Settings → Apps.` })

  const id = `int_${ulid().toLowerCase()}`
  const timestamp = Math.floor(Date.now() / 1000)
  const body = JSON.stringify({
    id,
    type: input.type,
    key: input.key,
    extension: extension.type,
    subject: input.subject,
    user: { id: user.id, name: user.name },
    action: input.action ?? null,
    values: input.values ?? null,
  })
  let response: Response
  try {
    response = await fetch(app.interactionsUrl, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'content-type': 'application/json', 'user-agent': 'Ticketer-Interactions/1', 'webhook-id': id, 'webhook-timestamp': String(timestamp), 'webhook-signature': await signWebhook(secret, id, timestamp, body) },
      body,
    })
  } catch (error) {
    log.warn('interaction failed', { app: app.id, key: input.key, error: error instanceof Error ? error.message : String(error) })
    throw createError({ status: 502, message: `${app.name} didn't answer in time` })
  }
  const raw = await response.text().catch(() => '')
  if (!response.ok) throw createError({ status: 502, message: `${app.name} answered ${response.status}` })
  if (raw.length > MAX_RESPONSE) throw createError({ status: 502, message: `${app.name} answered with more than 32 KB` })
  let json: unknown = {}
  try {
    json = raw ? JSON.parse(raw) : {}
  } catch {
    throw createError({ status: 502, message: `${app.name} answered with something that isn't JSON` })
  }
  const parsed = responseShape.safeParse(json)
  if (!parsed.success) throw createError({ status: 502, message: `${app.name} answered in a shape Ticketer doesn't understand` })
  return { card: parsed.data.card === undefined ? null : toCard(parsed.data.card), toast: parsed.data.toast ?? null, openUrl: parsed.data.openUrl ?? null, refresh: !!parsed.data.refresh }
}
