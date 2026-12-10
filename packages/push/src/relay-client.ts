/**
 * The Ticketer server's side of the relay protocol (relay.ts): signs each request with the relay key, sends at most
 * `RELAY_BATCH` messages per request, and tries again after network errors, rate limits and server errors.
 */
import {
  RELAY_BATCH,
  clampMessage,
  parseRelayKey,
  signRelayRequest,
  type RelayMessage,
  type RelayResult,
} from './relay.ts'

export interface RelayClientOptions {
  /** The relay's address, e.g. `https://push.example.com`. */
  url: string
  /** `<id>.<secret>`. */
  key: string
  fetch?: typeof fetch
  /** Tries per batch (default 3). */
  attempts?: number
  /** Waits between tries; tests pass a no-op. */
  sleep?: (ms: number) => Promise<void>
  userAgent?: string
}

export class RelayError extends Error {
  readonly status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.status = status
  }
}

const RETRY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])

export async function sendViaRelay(options: RelayClientOptions, messages: RelayMessage[]): Promise<RelayResult[]> {
  const key = parseRelayKey(options.key)
  const endpoint = new URL('v1/send', options.url.endsWith('/') ? options.url : `${options.url}/`).toString()
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init))
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)))
  const attempts = Math.max(1, options.attempts ?? 3)
  const results: RelayResult[] = []

  for (let start = 0; start < messages.length; start += RELAY_BATCH) {
    const batch = messages.slice(start, start + RELAY_BATCH).map(clampMessage)
    const body = JSON.stringify({ messages: batch })
    let outcome: RelayResult[] | null = null
    let lastError = ''
    for (let attempt = 1; attempt <= attempts && !outcome; attempt++) {
      let wait = 500 * 2 ** (attempt - 1)
      try {
        const response = await doFetch(endpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(options.userAgent && { 'user-agent': options.userAgent }),
            ...(await signRelayRequest(key, body)),
          },
          body,
        })
        if (response.ok) {
          const json = (await response.json().catch(() => null)) as { results?: RelayResult[] } | null
          if (!Array.isArray(json?.results)) throw new RelayError('The relay answered without results', response.status)
          outcome = batch.map(
            (m) =>
              json.results!.find((r) => r.token === m.token) ?? {
                token: m.token,
                status: 'failed',
                error: 'no_result',
              },
          )
          break
        }
        const text = (await response.text().catch(() => '')).slice(0, 200)
        lastError = `${response.status} ${text}`.trim()
        if (!RETRY_STATUS.has(response.status))
          throw new RelayError(`The relay refused the request: ${lastError}`, response.status)
        const retryAfter = Number(response.headers.get('retry-after'))
        if (Number.isFinite(retryAfter) && retryAfter > 0) wait = Math.min(retryAfter * 1000, 10_000)
      } catch (error) {
        if (error instanceof RelayError) throw error
        lastError = error instanceof Error ? error.message : String(error)
      }
      if (attempt < attempts) await sleep(wait)
    }
    results.push(
      ...(outcome ??
        batch.map((m): RelayResult => ({
          token: m.token,
          status: 'failed',
          retryable: true,
          error: lastError || 'unreachable',
        }))),
    )
  }
  return results
}
