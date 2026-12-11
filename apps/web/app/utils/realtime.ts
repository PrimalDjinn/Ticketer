/**
 * Resilient realtime client.
 *
 * Tries WebSocket first, then Server-Sent Events, then long polling, and keeps the connection alive across network
 * drops with exponential backoff. Listeners are registered once and survive transport switches. When a connection
 * comes back after a gap, a `resync` event fires so screens can refetch anything they missed: realtime delivery is
 * best-effort, the REST API is the source of truth.
 */

export type RealtimeStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed'

type Listener = (event: RealtimeEvent) => void
type Meta = 'status' | 'resync'

interface Transport {
  kind: RealtimeTransport
  close(): void
}

interface TransportCallbacks {
  onOpen(): void
  onEvent(event: RealtimeEvent): void
  onDrop(reason: string): void
}

const ORDER: RealtimeTransport[] = ['websocket', 'sse', 'poll']
const OPEN_TIMEOUT_MS = 8_000
const UPGRADE_RETRY_MS = 5 * 60_000
const KEEPALIVE_MS = 25_000

function parse(data: unknown): RealtimeEvent | null {
  if (typeof data !== 'string' || data === 'pong') return null
  try {
    const value = JSON.parse(data)
    return value && typeof value.type === 'string' ? (value as RealtimeEvent) : null
  } catch {
    return null
  }
}

/**
 * Where to connect when the page isn't served by the server it talks to (the desktop and mobile apps, app/native):
 * absolute URLs, and a one-time ticket in place of the session cookie.
 */
export interface RealtimeEndpoint {
  url(path: string): string
  ticket(): Promise<string>
}
let endpoint: RealtimeEndpoint | null = null
export function setRealtimeEndpoint(value: RealtimeEndpoint | null) {
  endpoint = value
}

/** `base` is the path the site is served at (`/` or e.g. `/acme/`): the realtime routes live under it. */
async function transportUrl(path: string, base: string, ws: boolean) {
  if (!endpoint) {
    const url = new URL(joinBasePath(base, path), location.href)
    if (ws) url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    return url.toString()
  }
  const url = new URL(endpoint.url(path))
  url.searchParams.set('ticket', await endpoint.ticket())
  if (ws) url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}

function openWebSocket(cb: TransportCallbacks, base: string): Transport {
  let ws: WebSocket | undefined
  let keepalive: ReturnType<typeof setInterval> | undefined
  let closed = false

  transportUrl('/_realtime/ws', base, true).then(
    (url) => {
      if (closed) return
      ws = new WebSocket(url)
      const socket = ws
      socket.onopen = () => {
        keepalive = setInterval(() => socket.readyState === WebSocket.OPEN && socket.send('ping'), KEEPALIVE_MS)
      }
      socket.onmessage = (message) => {
        const event = parse(message.data)
        if (!event) return
        if (event.type === 'hello') cb.onOpen()
        cb.onEvent(event)
      }
      socket.onclose = (event) => {
        clearInterval(keepalive)
        if (!closed) cb.onDrop(`websocket closed (${event.code})`)
      }
    },
    (error) => !closed && cb.onDrop(`no ticket: ${(error as Error).message}`),
  )
  return {
    kind: 'websocket',
    close() {
      closed = true
      clearInterval(keepalive)
      ws?.close()
    },
  }
}

function openEventSource(cb: TransportCallbacks, base: string): Transport {
  let source: EventSource | undefined
  let closed = false
  transportUrl('/_realtime/sse', base, false).then(
    (url) => {
      if (closed) return
      source = new EventSource(url, { withCredentials: !endpoint })
      const stream = source
      stream.onmessage = (message) => {
        const event = parse(message.data)
        if (!event) return
        if (event.type === 'hello') cb.onOpen()
        cb.onEvent(event)
      }
      stream.onerror = () => {
        // EventSource retries on its own, but we want our backoff and transport ladder to decide.
        stream.close()
        if (!closed) cb.onDrop('event stream error')
      }
    },
    (error) => !closed && cb.onDrop(`no ticket: ${(error as Error).message}`),
  )
  return {
    kind: 'sse',
    close() {
      closed = true
      source?.close()
    },
  }
}

function openLongPoll(cb: TransportCallbacks, base: string): Transport {
  const controller = new AbortController()
  let clientId: string | undefined
  let closed = false

  ;(async () => {
    // oxlint-disable-next-line no-unmodified-loop-condition -- close() sets it while the request is awaited
    while (!closed) {
      try {
        // A complete path, so it doesn't depend on the base Nuxt's $fetch adds by itself. The apps poll the server's
        // absolute address, with their token (app/native/plugin.client.ts).
        const events = await $fetch<string[]>(endpoint ? endpoint.url('/_realtime/poll') : joinBasePath(base, '/_realtime/poll'), {
          baseURL: endpoint ? undefined : '/',
          query: clientId ? { client: clientId } : {},
          signal: controller.signal,
          timeout: 40_000,
        })
        for (const raw of events) {
          const event = parse(raw)
          if (!event) continue
          if (event.type === 'hello') {
            clientId = event.body.clientId
            cb.onOpen()
          }
          cb.onEvent(event)
        }
      } catch (error) {
        if (!closed) cb.onDrop(`poll failed: ${(error as Error).message}`)
        return
      }
    }
  })()

  return {
    kind: 'poll',
    close() {
      closed = true
      controller.abort()
    },
  }
}

const OPENERS: Record<RealtimeTransport, (cb: TransportCallbacks, base: string) => Transport> = {
  websocket: openWebSocket,
  sse: openEventSource,
  poll: openLongPoll,
}

export class RealTime {
  status: RealtimeStatus = 'idle'
  transport: RealtimeTransport | null = null

  private listeners = new Map<string, Set<Listener>>()
  private meta = new Map<Meta, Set<() => void>>()
  private current: Transport | null = null
  private level = 0
  private attempt = 0
  private everOpened = false
  private openTimer?: ReturnType<typeof setTimeout>
  private retryTimer?: ReturnType<typeof setTimeout>
  private upgradeTimer?: ReturnType<typeof setTimeout>
  private stopped = true

  /** `base`: the path the site is served at (NUXT_APP_BASE_URL), `/` by default. */
  constructor(private readonly base = '/') {
    if (typeof window === 'undefined') return
    window.addEventListener('online', () => this.reconnectSoon())
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.status === 'reconnecting') this.reconnectSoon()
    })
  }

  /** Subscribe to one event type (or `*` for all). Returns an unsubscribe function. */
  on<T extends RealtimeEventType | '*'>(
    type: T,
    listener: (event: T extends '*' ? RealtimeEvent : Extract<RealtimeEvent, { type: T }>) => void,
  ) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type)!.add(listener as Listener)
    return () => this.listeners.get(type)?.delete(listener as Listener)
  }

  onMeta(type: Meta, listener: () => void) {
    if (!this.meta.has(type)) this.meta.set(type, new Set())
    this.meta.get(type)!.add(listener)
    return () => this.meta.get(type)?.delete(listener)
  }

  connect() {
    if (typeof window === 'undefined') return
    this.stopped = false
    this.level = 0
    this.attempt = 0
    this.open()
  }

  /** Drop the connection and start over, e.g. after signing in or out. */
  restart() {
    this.disconnect()
    this.connect()
  }

  disconnect() {
    this.stopped = true
    this.teardown()
    clearTimeout(this.retryTimer)
    clearTimeout(this.upgradeTimer)
    this.setStatus('closed')
  }

  private open() {
    this.teardown()
    const kind = ORDER[this.level]!
    this.setStatus(this.everOpened ? 'reconnecting' : 'connecting')
    let opened = false

    const transport = OPENERS[kind]({
      onOpen: () => {
        if (opened || this.current !== transport) return
        opened = true
        clearTimeout(this.openTimer)
        const wasGap = this.everOpened
        this.everOpened = true
        this.attempt = 0
        this.transport = kind
        this.setStatus('open')
        if (wasGap) this.emitMeta('resync')
        if (this.level > 0) this.scheduleUpgrade()
      },
      onEvent: (event) => this.dispatch(event),
      onDrop: (reason) => {
        if (this.current !== transport) return
        console.warn(`[realtime] ${kind}: ${reason}`)
        // A transport that never opened is unusable here (proxy, firewall): step down the ladder.
        this.fail(!opened)
      },
    }, this.base)
    this.current = transport
    this.openTimer = setTimeout(() => {
      if (!opened && this.current === transport) {
        console.warn(`[realtime] ${kind}: no answer in ${OPEN_TIMEOUT_MS / 1000}s`)
        this.fail(true)
      }
    }, OPEN_TIMEOUT_MS)
  }

  private fail(stepDown: boolean) {
    this.teardown()
    if (this.stopped) return
    if (stepDown && this.level < ORDER.length - 1) {
      this.level++
      this.open()
      return
    }
    if (stepDown) this.level = 0 // every transport failed: start the ladder again after backing off
    this.setStatus('reconnecting')
    const delay = Math.min(30_000, 1_000 * 2 ** this.attempt++) * (0.7 + Math.random() * 0.6)
    clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => this.open(), delay)
  }

  /** On a fallback transport, try WebSocket again every few minutes in case the obstacle went away. */
  private scheduleUpgrade() {
    clearTimeout(this.upgradeTimer)
    this.upgradeTimer = setTimeout(() => {
      if (this.stopped || this.level === 0) return
      let answered = false
      const probe = openWebSocket({
        onOpen: () => {
          answered = true
          probe.close()
          console.info('[realtime] websocket reachable again, upgrading')
          this.level = 0
          this.open()
        },
        onEvent: () => {},
        onDrop: () => this.scheduleUpgrade(),
      }, this.base)
      setTimeout(() => {
        if (answered) return
        probe.close()
        this.scheduleUpgrade()
      }, OPEN_TIMEOUT_MS)
    }, UPGRADE_RETRY_MS)
  }

  private reconnectSoon() {
    if (this.stopped || this.status === 'open') return
    clearTimeout(this.retryTimer)
    this.attempt = 0
    this.level = 0
    this.open()
  }

  private teardown() {
    clearTimeout(this.openTimer)
    const current = this.current
    this.current = null
    this.transport = null
    current?.close()
  }

  private dispatch(event: RealtimeEvent) {
    for (const key of [event.type, '*']) {
      for (const listener of this.listeners.get(key) ?? []) {
        try {
          listener(event)
        } catch (error) {
          console.error('[realtime] listener failed', error)
        }
      }
    }
  }

  private setStatus(status: RealtimeStatus) {
    if (this.status === status) return
    this.status = status
    this.emitMeta('status')
  }

  private emitMeta(type: Meta) {
    for (const listener of this.meta.get(type) ?? []) listener()
  }
}
