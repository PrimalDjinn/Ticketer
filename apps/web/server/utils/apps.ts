import type { H3Event } from 'h3'
import { and, eq, like } from 'drizzle-orm'
import { ulid } from 'ulid'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * Apps (rfcs/0001-apps-platform.md, phase 4). An app is software outside Ticketer that:
 *  - acts through `/api/v1` and `/mcp` as its own bot account (role member, never admin), within approved scopes;
 *  - hears events through its webhook (a `webhooks` row with `appId`), signed with the app's secret;
 *  - can add actions and panels to Ticketer's pages (phase 5) and be assigned work as an agent (phase 6).
 * Custom apps are created in Settings → Apps; shared apps are installed with OAuth from their manifest URL.
 */
const log = useLogger('apps')

export type AppRow = typeof schema.apps.$inferSelect

const httpsUrl = z.string().trim().max(2000).url()

export const EXTENSION_TYPES = ['ticket.action', 'task.action', 'conversation.action', 'ticket.panel', 'task.panel', 'conversation.panel'] as const

/** The app manifest, version 1. Unknown fields are ignored, so apps can add fields later Ticketer versions understand. */
export const appManifestShape = z.object({
  manifestVersion: z.literal(1),
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(500).default(''),
  homepage: httpsUrl.optional(),
  icon: httpsUrl.optional(),
  /** OAuth redirect URLs, for installing from the app's site (shared apps). */
  redirectUrls: z.array(httpsUrl).max(10).default([]),
  scopes: z.array(z.enum(API_SCOPES)).max(API_SCOPES.length).default([]),
  webhook: z
    .object({
      url: httpsUrl,
      events: z.array(z.union([z.literal('*'), z.enum(WEBHOOK_EVENTS)])).min(1),
      includeNotes: z.boolean().default(false),
      includeEmails: z.boolean().default(false),
    })
    .optional(),
  interactions: z.object({ url: httpsUrl }).optional(),
  extensions: z
    .array(z.object({ type: z.enum(EXTENSION_TYPES), key: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/), label: z.string().trim().min(1).max(40) }))
    .max(20)
    .default([]),
  bot: z
    .object({
      name: z.string().trim().min(1).max(40).optional(),
      /** Can be @mentioned and delegated work (phase 6, agents). */
      mentionable: z.boolean().default(false),
      assignable: z.boolean().default(false),
    })
    .default({ mentionable: false, assignable: false }),
})
export type AppManifest = z.output<typeof appManifestShape>

/** Fetches and validates a manifest from its URL, with the same address rules as webhooks. */
export async function fetchManifest(url: string): Promise<AppManifest> {
  const problem = await webhookUrlProblem(url)
  if (problem) throw createError({ status: 400, message: `Manifest address: ${problem}` })
  let response: Response
  try {
    // Redirects aren't followed (they could lead to a private address). Workers refuse redirect: 'error', so a
    // redirect comes back as a 3xx answer and is refused by the status check below.
    response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } })
  } catch (error) {
    throw createError({ status: 400, message: `Couldn't fetch the manifest: ${error instanceof Error ? error.message : String(error)}` })
  }
  if (!response.ok) throw createError({ status: 400, message: `The manifest address answered ${response.status}` })
  const text = await response.text()
  if (text.length > 64_000) throw createError({ status: 400, message: 'The manifest is larger than 64 KB' })
  return parseManifest(text)
}

export function parseManifest(input: string | unknown): AppManifest {
  let value = input
  if (typeof input === 'string') {
    try {
      value = JSON.parse(input)
    } catch {
      throw createError({ status: 400, message: 'The manifest is not valid JSON' })
    }
  }
  const parsed = appManifestShape.safeParse(value)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    throw createError({ status: 400, message: `The manifest is not valid: ${first?.path.join('.') || 'manifest'} ${first?.message ?? ''}`.trim() })
  }
  return parsed.data
}

/** A unique display name for the bot account, such as "Slack (app)". Human usernames can't contain spaces or brackets. */
async function botName(base: string) {
  const name = `${base.trim().slice(0, 40)} (app)`
  const taken = await db.select({ name: schema.users.name }).from(schema.users).where(like(schema.users.name, `${base.trim().slice(0, 40)} (app%`))
  if (!taken.some((t) => t.name === name)) return name
  for (let i = 2; i < 100; i++) if (!taken.some((t) => t.name === `${base.trim().slice(0, 40)} (app ${i})`)) return `${base.trim().slice(0, 40)} (app ${i})`
  return `${base.trim().slice(0, 30)} (app ${ulid().slice(-6)})`
}

/** Creates the app, its bot account and its webhook. Returns the signing secret, shown once. */
export async function installApp(
  event: H3Event,
  input: { kind: 'custom' | 'shared'; manifest: AppManifest; manifestUrl?: string | null; installedById: string },
) {
  const { manifest } = input
  if (manifest.webhook) await checkWebhookUrl(manifest.webhook.url)
  if (manifest.interactions) {
    const problem = await webhookUrlProblem(manifest.interactions.url)
    if (problem) throw createError({ status: 400, message: `Interactions address: ${problem}` })
  }
  const id = `ap_${ulid().toLowerCase()}`
  const secret = newWebhookSecret()
  const [bot] = await db
    .insert(schema.users)
    .values({ id: ulid(), name: await botName(manifest.bot.name ?? manifest.name), role: 'member', isGuest: false, botAppId: id, emailNotifications: false, taskReminders: false })
    .returning()
  const [app] = await db
    .insert(schema.apps)
    .values({
      id,
      kind: input.kind,
      name: manifest.name,
      description: manifest.description,
      homepageUrl: manifest.homepage ?? null,
      iconUrl: manifest.icon ?? null,
      manifestUrl: input.manifestUrl ?? null,
      manifest,
      scopes: manifest.scopes,
      botUserId: bot!.id,
      interactionsUrl: manifest.interactions?.url ?? null,
      signingSecret: await encryptSecret(secret),
      installedById: input.installedById,
      manifestCheckedAt: input.manifestUrl ? new Date() : null,
    })
    .returning()
  await syncAppWebhook(app!, secret)
  log.info('app installed', { app: id, name: manifest.name, kind: input.kind, by: input.installedById, scopes: manifest.scopes })
  await notifyAdminsOfInstall(event, app!)
  await audit(event, 'app.installed', { type: 'app', id, name: manifest.name }, { kind: input.kind, scopes: manifest.scopes, manifestUrl: input.manifestUrl ?? null })
  return { app: app!, secret }
}

async function notifyAdminsOfInstall(event: H3Event, app: AppRow) {
  const admins = (await adminIds()).filter((id) => id !== app.installedById)
  if (admins.length) await notify(event, admins, { type: 'app', message: `The app “${app.name}” was installed`, link: '/settings/apps' })
}

/** Keeps the app's webhook in step with its manifest (created, changed or removed), signed with the app's secret. */
export async function syncAppWebhook(app: AppRow, plainSecret?: string) {
  const manifest = app.manifest as AppManifest
  const [existing] = await db.select().from(schema.webhooks).where(eq(schema.webhooks.appId, app.id))
  if (!manifest.webhook) {
    if (existing) await db.delete(schema.webhooks).where(eq(schema.webhooks.id, existing.id))
    return
  }
  const secret = plainSecret ? await encryptSecret(plainSecret) : app.signingSecret
  const values = {
    name: app.name,
    url: manifest.webhook.url,
    events: manifest.webhook.events.includes('*') ? ['*'] : [...new Set(manifest.webhook.events)],
    // Notes and emails only if the app also has the scope for them.
    includeNotes: manifest.webhook.includeNotes && app.scopes.includes('notes:read'),
    includeEmails: manifest.webhook.includeEmails && app.scopes.includes('people:read'),
    secret,
    enabled: app.enabled,
  }
  if (existing) await db.update(schema.webhooks).set(values).where(eq(schema.webhooks.id, existing.id))
  else await db.insert(schema.webhooks).values({ id: `wh_${ulid().toLowerCase()}`, appId: app.id, ...values })
}

/** A token for the app's bot. Custom apps get one that doesn't expire; OAuth installs get 1 hour plus a refresh token. */
export async function issueAppToken(app: AppRow, opts: { oauth?: boolean } = {}) {
  if (!app.botUserId) throw createError({ status: 409, message: 'This app has no bot account' })
  const token = `tka_${randomToken(20)}`
  const refresh = opts.oauth ? `tkr_${randomToken(24)}` : null
  await db.insert(schema.apiTokens).values({
    id: ulid(),
    userId: app.botUserId,
    name: app.name,
    kind: 'app',
    appId: app.id,
    clientId: app.manifestUrl,
    keyHash: await sha256(token),
    keyPrefix: token.slice(0, 12),
    scopes: app.scopes,
    expiresAt: opts.oauth ? new Date(Date.now() + 3600_000) : null,
    refreshHash: refresh ? await sha256(refresh) : null,
    refreshExpiresAt: refresh ? new Date(Date.now() + 90 * 86_400_000) : null,
  })
  return { token, refresh }
}

/** Stops every token of the app (rotate, turn off, uninstall). */
export async function revokeAppTokens(appId: string) {
  await db.delete(schema.apiTokens).where(eq(schema.apiTokens.appId, appId))
}

export async function setAppEnabled(app: AppRow, enabled: boolean) {
  await db.update(schema.apps).set({ enabled }).where(eq(schema.apps.id, app.id))
  await db.update(schema.webhooks).set({ enabled }).where(eq(schema.webhooks.appId, app.id))
  if (!enabled) await endAppSessions(app.id)
}

/** Uninstall: tokens, webhook and app go; the bot account stays (history still shows what it did) but can't act. */
export async function uninstallApp(app: AppRow) {
  await revokeAppTokens(app.id)
  await endAppSessions(app.id)
  await db.delete(schema.webhooks).where(eq(schema.webhooks.appId, app.id))
  await db.delete(schema.apps).where(eq(schema.apps.id, app.id))
  log.info('app uninstalled', { app: app.id, name: app.name })
}

/**
 * Re-reads a shared app's manifest. Fewer scopes, new names, URLs and extensions apply at once; more scopes wait in
 * `pendingScopes` until an admin approves them (as GitHub does).
 */
export async function refreshAppManifest(app: AppRow) {
  if (!app.manifestUrl) return app
  const manifest = await fetchManifest(app.manifestUrl)
  const added = manifest.scopes.filter((s) => !app.scopes.includes(s))
  const scopes = added.length ? app.scopes.filter((s) => (manifest.scopes as string[]).includes(s)) : manifest.scopes
  const [updated] = await db
    .update(schema.apps)
    .set({
      name: manifest.name,
      description: manifest.description,
      homepageUrl: manifest.homepage ?? null,
      iconUrl: manifest.icon ?? null,
      manifest,
      scopes,
      pendingScopes: added.length ? manifest.scopes : null,
      interactionsUrl: manifest.interactions?.url ?? null,
      manifestCheckedAt: new Date(),
    })
    .where(eq(schema.apps.id, app.id))
    .returning()
  await db.update(schema.apiTokens).set({ scopes }).where(eq(schema.apiTokens.appId, app.id))
  await syncAppWebhook(updated!)
  return updated!
}

export async function approvePendingScopes(app: AppRow) {
  if (!app.pendingScopes) return app
  const [updated] = await db.update(schema.apps).set({ scopes: app.pendingScopes, pendingScopes: null }).where(eq(schema.apps.id, app.id)).returning()
  await db.update(schema.apiTokens).set({ scopes: app.pendingScopes }).where(eq(schema.apiTokens.appId, app.id))
  await syncAppWebhook(updated!)
  return updated!
}

export function toAppDTO(app: AppRow, bot?: { id: string; name: string | null } | null) {
  const manifest = app.manifest as AppManifest
  return {
    id: app.id,
    kind: app.kind,
    name: app.name,
    description: app.description,
    homepageUrl: app.homepageUrl,
    iconUrl: app.iconUrl,
    manifestUrl: app.manifestUrl,
    scopes: app.scopes,
    pendingScopes: app.pendingScopes ?? null,
    enabled: app.enabled,
    bot: bot ? { id: bot.id, name: bot.name } : null,
    webhook: manifest.webhook ? { url: manifest.webhook.url, events: manifest.webhook.events } : null,
    interactionsUrl: app.interactionsUrl,
    extensions: manifest.extensions,
    createdAt: app.createdAt,
  }
}
export type AppDTO = ReturnType<typeof toAppDTO>

export async function appsWithBots(rows: AppRow[]) {
  const ids = rows.map((r) => r.botUserId).filter((id): id is string => !!id)
  const bots = ids.length ? await db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inList(schema.users.id, ids)) : []
  return rows.map((row) => toAppDTO(row, bots.find((b) => b.id === row.botUserId)))
}

export async function loadApp(id: string) {
  const app = await db.query.apps.findFirst({ where: eq(schema.apps.id, id) })
  if (!app) throw createError({ status: 404, message: 'App not found' })
  return app
}

/** The enabled app behind a bot user, if any. */
export async function appForBot(userId: string) {
  const [row] = await db.select().from(schema.apps).where(and(eq(schema.apps.botUserId, userId), eq(schema.apps.enabled, true)))
  return row ?? null
}
