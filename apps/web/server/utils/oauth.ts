import type { H3Event } from 'h3'
import { and, eq, gt } from 'drizzle-orm'
import { ulid } from 'ulid'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * OAuth 2.1 authorization server (authorization code + PKCE S256, refresh tokens), for two kinds of client:
 *  - AI assistants and other tools acting for a person (MCP connectors): the token acts as that person, like a
 *    personal access token, within the scopes they approve. Clients identify with a client ID metadata document (the
 *    `client_id` is an https URL serving JSON with `client_id` and `redirect_uris`) or register dynamically (RFC 7591).
 *  - Shared apps: the `client_id` is the app's manifest URL. An admin approves, which installs the app, and the app
 *    gets a token for its bot account plus, once, its signing secret.
 *  - The desktop and mobile apps (`NATIVE_APP`, shared/utils/native-app.ts): a built-in public client with a
 *    private-use redirect scheme. Its token acts as the person in the whole app, like a browser session
 *    (server/utils/native-app.ts), and is not an API token: /api/v1 and /mcp refuse it for lack of scopes.
 * Discovery: /.well-known/oauth-authorization-server and /.well-known/oauth-protected-resource (RFC 8414, RFC 9728).
 */
const log = useLogger('oauth')

const ACCESS_TTL_MS = 3600_000
const REFRESH_TTL_MS = 90 * 86_400_000
const CODE_TTL_MS = 10 * 60_000

export interface OAuthClient {
  type: 'client' | 'app' | 'native'
  id: string
  name: string
  redirectUris: string[]
  homepage: string | null
  icon: string | null
  manifest: AppManifest | null
}

export function oauthError(status: number, error: string, description: string) {
  return createError({ status, message: description, data: { error, error_description: description } })
}

/** Redirect URIs must be https, or http on a loopback host (native and command-line clients). */
export function allowedRedirectUri(uri: string) {
  try {
    const url = new URL(uri)
    if (url.hash) return false
    if (url.protocol === 'https:') return true
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  } catch {
    return false
  }
}

const metadataDocument = z.object({
  client_id: z.string(),
  client_name: z.string().max(100).optional(),
  client_uri: z.string().url().optional(),
  logo_uri: z.string().url().optional(),
  redirect_uris: z.array(z.string()).min(1).max(20),
})

const cache = new Map<string, { at: number; client: OAuthClient }>()

/** Who `clientId` is: a metadata document URL, an app manifest URL, or a dynamically registered client. */
export async function resolveClient(clientId: string): Promise<OAuthClient> {
  if (clientId === NATIVE_APP.clientId) {
    return { type: 'native', id: clientId, name: NATIVE_APP.name, redirectUris: [...NATIVE_APP.redirectUris], homepage: null, icon: null, manifest: null }
  }
  const hit = cache.get(clientId)
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.client
  let client: OAuthClient
  if (/^https?:\/\//.test(clientId)) {
    const problem = await webhookUrlProblem(clientId)
    if (problem) throw oauthError(400, 'invalid_client', `client_id: ${problem}`)
    let json: unknown
    try {
      // Redirects aren't followed (they could lead to a private address). Workers refuse redirect: 'error', so a
      // redirect comes back as a 3xx answer and is refused by the status check below.
      const response = await fetch(clientId, { redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } })
      if (!response.ok) throw new Error(`answered ${response.status}`)
      const text = await response.text()
      if (text.length > 64_000) throw new Error('is larger than 64 KB')
      json = JSON.parse(text)
    } catch (error) {
      throw oauthError(400, 'invalid_client', `Couldn't read the client document at client_id: ${error instanceof Error ? error.message : String(error)}`)
    }
    if ((json as { manifestVersion?: unknown })?.manifestVersion !== undefined) {
      const manifest = parseManifest(json)
      client = { type: 'app', id: clientId, name: manifest.name, redirectUris: manifest.redirectUrls, homepage: manifest.homepage ?? null, icon: manifest.icon ?? null, manifest }
    } else {
      const doc = metadataDocument.safeParse(json)
      if (!doc.success || doc.data.client_id !== clientId) throw oauthError(400, 'invalid_client', 'The client document must list client_id (its own address) and redirect_uris')
      client = {
        type: 'client',
        id: clientId,
        name: doc.data.client_name ?? new URL(clientId).hostname,
        redirectUris: doc.data.redirect_uris,
        homepage: doc.data.client_uri ?? null,
        icon: doc.data.logo_uri ?? null,
        manifest: null,
      }
    }
  } else {
    const row = await db.query.oauthClients.findFirst({ where: eq(schema.oauthClients.id, clientId) })
    if (!row) throw oauthError(400, 'invalid_client', 'Unknown client_id')
    client = { type: 'client', id: row.id, name: row.name, redirectUris: row.redirectUris, homepage: null, icon: null, manifest: null }
  }
  cache.set(clientId, { at: Date.now(), client })
  if (cache.size > 500) cache.clear()
  return client
}

export const authorizeQuery = z.object({
  response_type: z.literal('code', { error: 'response_type must be "code"' }),
  client_id: z.string().min(1).max(2000),
  redirect_uri: z.string().min(1).max(2000),
  code_challenge: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/, 'code_challenge must be a PKCE S256 challenge'),
  code_challenge_method: z.literal('S256', { error: 'code_challenge_method must be S256' }),
  scope: z.string().max(1000).optional(),
  state: z.string().max(2000).optional(),
  resource: z.string().max(2000).optional(),
})
export type AuthorizeRequest = z.output<typeof authorizeQuery>

/** Checks an authorization request: the client, its redirect URI, and which requested scopes exist. */
export async function checkAuthorizeRequest(input: AuthorizeRequest) {
  const client = await resolveClient(input.client_id)
  // The app's private-use scheme is fixed in code; every other client needs https or a loopback address.
  const allowed = client.type === 'native' || allowedRedirectUri(input.redirect_uri)
  if (!client.redirectUris.includes(input.redirect_uri) || !allowed) {
    throw oauthError(400, 'invalid_request', 'redirect_uri is not one of the client’s registered addresses')
  }
  const requested = (input.scope ?? '').split(/\s+/).filter((s): s is ApiScope => (API_SCOPES as readonly string[]).includes(s))
  return { client, requested }
}

/** The redirect back to the client, with the code or an error. */
export function clientRedirect(event: H3Event, input: AuthorizeRequest, params: Record<string, string>) {
  const url = new URL(input.redirect_uri)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  if (input.state) url.searchParams.set('state', input.state)
  url.searchParams.set('iss', requestSiteRoot(event))
  return url.toString()
}

export async function newAuthorizationCode(input: AuthorizeRequest, grant: { userId: string; scopes: string[]; appId?: string | null }) {
  const code = randomToken(24)
  await db.insert(schema.oauthCodes).values({
    codeHash: await sha256(code),
    clientId: input.client_id,
    redirectUri: input.redirect_uri,
    codeChallenge: input.code_challenge,
    scopes: grant.scopes,
    userId: grant.userId,
    appId: grant.appId ?? null,
    resource: input.resource ?? null,
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  })
  return code
}

async function s256(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

interface TokenResponse {
  access_token: string
  token_type: 'Bearer'
  expires_in: number
  refresh_token: string
  scope: string
  webhook_secret?: string
}

/** `grant_type=authorization_code`: checks the code, the PKCE verifier and the redirect URI, and issues tokens. */
export async function exchangeCode(input: { code: string; client_id: string; redirect_uri: string; code_verifier: string }): Promise<TokenResponse> {
  const codeHash = await sha256(input.code)
  // Single use: delete as we read.
  const [row] = await db.delete(schema.oauthCodes).where(eq(schema.oauthCodes.codeHash, codeHash)).returning()
  if (!row || row.expiresAt.getTime() < Date.now()) throw oauthError(400, 'invalid_grant', 'The code is invalid, used or expired')
  if (row.clientId !== input.client_id || row.redirectUri !== input.redirect_uri) throw oauthError(400, 'invalid_grant', 'The code was issued to another client or redirect_uri')
  if ((await s256(input.code_verifier)) !== row.codeChallenge) throw oauthError(400, 'invalid_grant', 'code_verifier does not match the code_challenge')

  if (row.appId) {
    const app = await loadApp(row.appId)
    const { token, refresh } = await issueAppToken(app, { oauth: true })
    const secret = await decryptSecret(app.signingSecret)
    log.info('app token issued', { app: app.id })
    return { access_token: token, token_type: 'Bearer', expires_in: ACCESS_TTL_MS / 1000, refresh_token: refresh!, scope: app.scopes.join(' '), ...(secret ? { webhook_secret: secret } : {}) }
  }
  if (await isSuspended(row.userId)) throw oauthError(400, 'invalid_grant', 'This account is suspended')
  const client = await resolveClient(row.clientId).catch(() => null)
  const access = `tko_${randomToken(20)}`
  const refresh = `tkr_${randomToken(24)}`
  await db.insert(schema.apiTokens).values({
    id: ulid(),
    userId: row.userId,
    name: client?.name ?? 'Connected app',
    kind: 'oauth',
    clientId: row.clientId,
    keyHash: await sha256(access),
    keyPrefix: access.slice(0, 12),
    scopes: row.scopes,
    expiresAt: new Date(Date.now() + ACCESS_TTL_MS),
    refreshHash: await sha256(refresh),
    refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
  })
  log.info('client authorized', { client: row.clientId, user: row.userId, scopes: row.scopes })
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_MS / 1000, refresh_token: refresh, scope: row.scopes.join(' ') }
}

/** `grant_type=refresh_token`: rotates both tokens. A refresh token works once. */
export async function refreshTokens(input: { refresh_token: string; client_id?: string }): Promise<TokenResponse> {
  const hash = await sha256(input.refresh_token)
  const row = await db.query.apiTokens.findFirst({ where: and(eq(schema.apiTokens.refreshHash, hash), gt(schema.apiTokens.refreshExpiresAt, new Date())) })
  if (!row) throw oauthError(400, 'invalid_grant', 'The refresh token is invalid, used or expired')
  if (input.client_id && row.clientId && input.client_id !== row.clientId) throw oauthError(400, 'invalid_grant', 'The refresh token was issued to another client')
  // The apps sign in like a browser does, so turning off access tokens doesn't sign them out.
  if (row.clientId !== NATIVE_APP.clientId && !(await apiTokensEnabled())) throw oauthError(400, 'invalid_grant', 'An admin has turned off access tokens')
  if (await isSuspended(row.userId)) throw oauthError(400, 'invalid_grant', 'This account is suspended')
  let scopes = row.scopes
  if (row.appId) {
    let app = await loadApp(row.appId).catch(() => null)
    if (!app?.enabled) throw oauthError(400, 'invalid_grant', 'The app is turned off or was uninstalled')
    // Shared apps: look for manifest changes about once a day.
    if (app.manifestUrl && (!app.manifestCheckedAt || Date.now() - app.manifestCheckedAt.getTime() > 86_400_000)) {
      app = await refreshAppManifest(app).catch(() => app!)
    }
    scopes = app.scopes
  }
  const prefix = row.kind === 'app' ? 'tka' : 'tko'
  const access = `${prefix}_${randomToken(20)}`
  const refresh = `tkr_${randomToken(24)}`
  await db
    .update(schema.apiTokens)
    .set({ keyHash: await sha256(access), keyPrefix: access.slice(0, 12), refreshHash: await sha256(refresh), expiresAt: new Date(Date.now() + ACCESS_TTL_MS), refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS), scopes })
    .where(eq(schema.apiTokens.id, row.id))
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_MS / 1000, refresh_token: refresh, scope: scopes.join(' ') }
}

/** RFC 7009: revokes an access or refresh token. Unknown tokens are fine (200), as the RFC asks. */
export async function revokeToken(token: string) {
  const hash = await sha256(token)
  const rows = [
    ...(await db.delete(schema.apiTokens).where(eq(schema.apiTokens.keyHash, hash)).returning({ id: schema.apiTokens.id })),
    ...(await db.delete(schema.apiTokens).where(eq(schema.apiTokens.refreshHash, hash)).returning({ id: schema.apiTokens.id })),
  ]
  // An app sign-in's phones stop getting pushes.
  if (rows.length) await db.delete(schema.pushDevices).where(inList(schema.pushDevices.grantId, rows.map((r) => r.id)))
}

export const registrationBody = z.object({
  client_name: z.string().trim().min(1).max(100).default('MCP client'),
  redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
  token_endpoint_auth_method: z.literal('none').optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
})

/** RFC 7591 dynamic registration, for MCP clients that predate client ID metadata documents. Public clients only. */
export async function registerClient(input: z.output<typeof registrationBody>) {
  const bad = input.redirect_uris.find((uri) => !allowedRedirectUri(uri))
  if (bad) throw oauthError(400, 'invalid_redirect_uri', `Redirect URIs must be https, or http on localhost: ${bad}`)
  const [row] = await db.insert(schema.oauthClients).values({ id: `oc_${ulid().toLowerCase()}`, name: input.client_name, redirectUris: input.redirect_uris }).returning()
  return {
    client_id: row!.id,
    client_name: row!.name,
    redirect_uris: row!.redirectUris,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  }
}

/**
 * RFC 8414 metadata. The issuer is the site on the host the client asked (the origin, plus the base path when Ticketer
 * is served under one: `https://x.example/acme`), so it always matches the address the document was fetched from.
 */
export function authorizationServerMetadata(event: H3Event) {
  const origin = requestSiteRoot(event)
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [...API_SCOPES],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  }
}

export function protectedResourceMetadata(event: H3Event, path = '/mcp') {
  const origin = requestSiteRoot(event)
  return {
    resource: `${origin}${path}`,
    authorization_servers: [origin],
    scopes_supported: [...API_SCOPES],
    bearer_methods_supported: ['header'],
    resource_name: 'Ticketer',
  }
}
