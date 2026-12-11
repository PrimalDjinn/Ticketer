/**
 * Firebase Cloud Messaging, HTTP v1 API. A Google service account signs a JWT (RS256), trades it for an OAuth access
 * token (an hour), and sends one message per device token. Android messages are data-only with high priority, so the
 * app builds the notification itself and a tap opens the linked page.
 */
import { importPrivateKey, signJwt } from './jwt.ts'
import type { PushContent, SendResult } from './types.ts'

export interface ServiceAccount {
  project_id: string
  client_email: string
  private_key: string
  token_uri?: string
}

export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const FCM_URL = 'https://fcm.googleapis.com'

/** Reads the service account JSON Firebase downloads (Project settings > Service accounts > Generate new private key). */
export function parseServiceAccount(json: string): ServiceAccount {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    throw new Error('The FCM service account is not JSON')
  }
  const account = value as Partial<ServiceAccount>
  for (const field of ['project_id', 'client_email', 'private_key'] as const) {
    if (typeof account[field] !== 'string' || !account[field])
      throw new Error(`The FCM service account has no ${field}`)
  }
  return account as ServiceAccount
}

/** The signed assertion a service account trades for an access token (RFC 7523). */
export async function serviceAccountAssertion(
  account: ServiceAccount,
  options: { now?: number; audience?: string } = {},
) {
  const iat = Math.floor((options.now ?? Date.now()) / 1000)
  const key = await importPrivateKey(account.private_key, 'RS256')
  return signJwt(
    { typ: 'JWT' },
    {
      iss: account.client_email,
      scope: FCM_SCOPE,
      aud: options.audience ?? account.token_uri ?? GOOGLE_TOKEN_URL,
      iat,
      exp: iat + 3600,
    },
    key,
    'RS256',
  )
}

/** The FCM v1 message for one device. Values in `data` must be strings. */
export function fcmMessage(token: string, content: PushContent, options: { ttlSeconds?: number } = {}) {
  const data: Record<string, string> = { title: content.title }
  if (content.body) data.body = content.body
  if (content.link) data.link = content.link
  if (content.server) data.server = content.server
  if (content.tag) data.tag = content.tag
  return {
    message: {
      token,
      data,
      android: {
        priority: 'high',
        ttl: `${options.ttlSeconds ?? 86_400}s`,
        ...(content.tag && { collapse_key: content.tag.slice(0, 100) }),
      },
    },
  }
}

export interface FcmOptions {
  fetch?: typeof fetch
  /** For tests and mocks: where tokens and messages go instead of Google's servers. */
  oauthUrl?: string
  apiUrl?: string
}

export class FcmClient {
  readonly account: ServiceAccount
  private readonly fetch: typeof fetch
  private readonly oauthUrl: string
  private readonly apiUrl: string
  private token: Promise<{ value: string; expiresAt: number }> | null = null

  constructor(account: ServiceAccount, options: FcmOptions = {}) {
    this.account = account
    this.fetch = options.fetch ?? ((input, init) => fetch(input, init))
    this.oauthUrl = options.oauthUrl ?? account.token_uri ?? GOOGLE_TOKEN_URL
    this.apiUrl = (options.apiUrl ?? FCM_URL).replace(/\/$/, '')
  }

  /** An OAuth access token for FCM, cached until five minutes before it expires. */
  async accessToken(force = false): Promise<string> {
    const cached = this.token && (await this.token.catch(() => null))
    if (!force && cached && cached.expiresAt - Date.now() > 300_000) return cached.value
    this.token = (async () => {
      const assertion = await serviceAccountAssertion(this.account, {
        audience: this.account.token_uri ?? GOOGLE_TOKEN_URL,
      })
      const response = await this.fetch(this.oauthUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
      })
      const json = (await response.json().catch(() => null)) as {
        access_token?: string
        expires_in?: number
        error?: string
      } | null
      if (!response.ok || !json?.access_token)
        throw new Error(`Google refused the service account (${response.status} ${json?.error ?? ''})`.trim())
      return { value: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 }
    })()
    this.token.catch(() => (this.token = null))
    return (await this.token).value
  }

  /** Sends one message. `invalid` means the token is gone for good: forget the device. */
  async send(token: string, content: PushContent, options: { ttlSeconds?: number } = {}): Promise<SendResult> {
    let access: string
    try {
      access = await this.accessToken()
    } catch (error) {
      return { status: 'failed', retryable: true, error: error instanceof Error ? error.message : String(error) }
    }
    const url = `${this.apiUrl}/v1/projects/${encodeURIComponent(this.account.project_id)}/messages:send`
    let response: Response
    try {
      response = await this.fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
        body: JSON.stringify(fcmMessage(token, content, options)),
      })
    } catch (error) {
      return { status: 'failed', retryable: true, error: error instanceof Error ? error.message : String(error) }
    }
    if (response.ok) return { status: 'sent' }
    const json = (await response.json().catch(() => null)) as {
      error?: { status?: string; message?: string; details?: { errorCode?: string }[] }
    } | null
    const code =
      json?.error?.details?.find((d) => d.errorCode)?.errorCode ?? json?.error?.status ?? String(response.status)
    if (response.status === 401) this.token = null
    // UNREGISTERED (404): the app was uninstalled or the token rotated. INVALID_ARGUMENT on a token: it never existed.
    if (
      code === 'UNREGISTERED' ||
      response.status === 404 ||
      (code === 'INVALID_ARGUMENT' && /token/i.test(json?.error?.message ?? ''))
    ) {
      return { status: 'invalid', error: code }
    }
    return {
      status: 'failed',
      retryable: response.status === 429 || response.status >= 500 || response.status === 401,
      error: code,
    }
  }
}
