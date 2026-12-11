/**
 * The relay's side of the Tenzi control plane (CONTROL_PLANE_URL), for keys it issues:
 *
 *   GET  /api/relay/denylist  the key ids to refuse: { generatedAt, entries: [{ id, reason, until }] }
 *   POST /api/relay/usage     { month: "2026-12", counts: { <key id>: <pushes since the last report> } }
 *                             answers { recorded, overAllowance, generatedAt, entries }: the denylist after the report
 *
 * Both carry `Authorization: Bearer <service token>` (keys.ts). The denylist is kept for a minute in memory and, on
 * Workers, in the Cache API so a location's isolates share it. When the control plane can't be reached the relay keeps
 * the last list it had (fails open) and logs it.
 */
import { DERIVED_KEY_ID, type KeyDeriver } from './keys.ts'

export interface DenylistEntry {
  reason: 'revoked' | 'quota'
  /** When the key works again (ms since the epoch); null for good. */
  until: number | null
}

/** The Cache API, as on Workers (`caches.default`). */
export interface DenylistCache {
  match(request: Request): Promise<Response | undefined>
  put(request: Request, response: Response): Promise<void>
}

export interface ControlPlaneOptions {
  url: string
  keys: KeyDeriver
  fetch: typeof fetch
  now: () => number
  log: (message: string, fields?: Record<string, unknown>) => void
  cache?: DenylistCache | null
}

/** How long a denylist is used before it's fetched again. */
export const DENYLIST_TTL_MS = 60_000
/** After a failed fetch, how long to wait before trying again. */
const RETRY_MS = 15_000
/** Usage is reported at most this often. */
export const REPORT_EVERY_MS = 60_000
const TIMEOUT_MS = 5_000
/** The control plane takes at most this many keys per report. */
const KEYS_PER_REPORT = 5000

function parseEntries(value: unknown): Map<string, DenylistEntry> | null {
  const entries = (value as { entries?: unknown } | null)?.entries
  if (!Array.isArray(entries)) return null
  const list = new Map<string, DenylistEntry>()
  for (const entry of entries as { id?: unknown; reason?: unknown; until?: unknown }[]) {
    if (!entry || typeof entry.id !== 'string' || (entry.reason !== 'revoked' && entry.reason !== 'quota')) continue
    const until = typeof entry.until === 'string' ? Date.parse(entry.until) : null
    list.set(entry.id, { reason: entry.reason, until: Number.isNaN(until) ? null : until })
  }
  return list
}

/** `YYYY-MM` in UTC: the control plane counts pushes per calendar month. */
export function monthOf(time: number) {
  return new Date(time).toISOString().slice(0, 7)
}

export class ControlPlane {
  private list = new Map<string, DenylistEntry>()
  /** When the list was last fetched (or a fetch last failed); 0 before the first fetch. */
  private fetchedAt = 0
  private inflight: Promise<void> | null = null
  private readonly counts = new Map<string, Map<string, number>>()
  private lastReport = 0
  private reporting: Promise<void> | null = null
  private readonly options: ControlPlaneOptions
  private readonly cacheKey: Request

  constructor(options: ControlPlaneOptions) {
    this.options = options
    this.options.url = options.url.replace(/\/+$/, '')
    // An address only this Worker uses: the Cache API keys entries by URL.
    this.cacheKey = new Request(`https://push-relay.invalid/denylist?from=${encodeURIComponent(this.options.url)}`)
  }

  private async call(path: string, init: RequestInit = {}) {
    return this.options.fetch(`${this.options.url}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${await this.options.keys.serviceToken()}`,
        accept: 'application/json',
        ...(init.body !== undefined && { 'content-type': 'application/json' }),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  }

  private use(list: Map<string, DenylistEntry>, at: number) {
    this.list = list
    this.fetchedAt = at
  }

  private async share(body: unknown) {
    if (!this.options.cache) return
    try {
      await this.options.cache.put(
        this.cacheKey,
        new Response(JSON.stringify(body), {
          headers: {
            'content-type': 'application/json',
            'cache-control': `max-age=${DENYLIST_TTL_MS / 1000}`,
            'x-fetched-at': String(this.options.now()),
          },
        }),
      )
    } catch (error) {
      this.options.log('could not cache the denylist', { error: String(error) })
    }
  }

  private async refresh() {
    const now = this.options.now()
    const cached = await this.options.cache?.match(this.cacheKey).catch(() => undefined)
    if (cached) {
      const at = Number(cached.headers.get('x-fetched-at'))
      const list = parseEntries(await cached.json().catch(() => null))
      if (list && at && now - at < DENYLIST_TTL_MS) return this.use(list, at)
    }
    try {
      const response = await this.call('/api/relay/denylist')
      if (!response.ok) throw new Error(`the control plane answered ${response.status}`)
      const body = await response.json()
      const list = parseEntries(body)
      if (!list) throw new Error('the control plane answered without entries')
      this.use(list, now)
      await this.share(body)
    } catch (error) {
      // Fail open: keep the last list, and try again a little later.
      this.options.log('could not fetch the denylist', { error: String(error), keeping: this.list.size })
      this.fetchedAt = now - DENYLIST_TTL_MS + RETRY_MS
    }
  }

  private due() {
    return this.options.now() - this.fetchedAt >= DENYLIST_TTL_MS
  }

  /** Starts fetching the list if it's older than a minute (one fetch at a time). */
  refreshIfDue(): Promise<void> | null {
    if (!this.due()) return null
    this.inflight ??= this.refresh().finally(() => (this.inflight = null))
    return this.inflight
  }

  /**
   * The denylist entry for `id` while it applies. Waits for the first fetch; afterwards uses the list it has and
   * refreshes it in the background (`defer`, ctx.waitUntil on Workers).
   */
  async check(id: string, defer: (promise: Promise<unknown>) => void): Promise<DenylistEntry | null> {
    if (this.fetchedAt === 0) await this.refreshIfDue()
    else {
      const refreshing = this.refreshIfDue()
      if (refreshing) defer(refreshing)
    }
    const entry = this.list.get(id)
    if (!entry || (entry.until !== null && entry.until <= this.options.now())) return null
    return entry
  }

  /** Counts pushes delivered for a key the control plane issued. */
  count(id: string, pushes: number) {
    if (pushes > 0 && DERIVED_KEY_ID.test(id)) this.add(monthOf(this.options.now()), id, pushes)
  }

  /** Whether there are counts to report and the last report was a minute ago or more. */
  reportDue() {
    return this.counts.size > 0 && !this.reporting && this.options.now() - this.lastReport >= REPORT_EVERY_MS
  }

  /** Reports the counts since the last report, then resets them. The answer is the fresh denylist. */
  report(): Promise<void> {
    this.reporting ??= this.sendReport().finally(() => (this.reporting = null))
    return this.reporting
  }

  private async sendReport() {
    this.lastReport = this.options.now()
    const pending = [...this.counts].sort(([a], [b]) => a.localeCompare(b))
    this.counts.clear()
    for (const [month, counts] of pending) {
      const ids = [...counts.keys()]
      for (let i = 0; i < ids.length; i += KEYS_PER_REPORT) {
        const part = Object.fromEntries(ids.slice(i, i + KEYS_PER_REPORT).map((id) => [id, counts.get(id)!]))
        let retry = false
        try {
          const response = await this.call('/api/relay/usage', {
            method: 'POST',
            body: JSON.stringify({ month, counts: part }),
          })
          if (response.ok) {
            const body = await response.json()
            const list = parseEntries(body)
            if (list) {
              this.use(list, this.options.now())
              await this.share(body)
            }
            continue
          }
          // A refused report (a wrong token answers 404) would be refused again: drop it.
          retry = response.status >= 500 || response.status === 429
          this.options.log('the control plane refused the usage report', { status: response.status, retry })
        } catch (error) {
          retry = true
          this.options.log('could not report usage', { error: String(error) })
        }
        if (retry) for (const [id, n] of Object.entries(part)) this.add(month, id, n)
      }
    }
  }

  private add(month: string, id: string, n: number) {
    let counts = this.counts.get(month)
    if (!counts) this.counts.set(month, (counts = new Map()))
    counts.set(id, (counts.get(id) ?? 0) + n)
  }
}
