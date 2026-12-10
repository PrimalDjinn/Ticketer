/**
 * Which network address a request came from, for rate limits and logs. Pure helpers: the server wrapper is `clientIp`
 * in server/utils/rate-limit.ts.
 *
 * `NUXT_TRUST_PROXY` says how far to trust forwarding headers on Node (Docker):
 *  - unset, `false`, `0`: nothing; use the connecting address. Headers anyone can send are ignored.
 *  - `true` or a number N: N proxies (true = 1) add themselves to `X-Forwarded-For`; the client is the Nth entry from
 *    the right. Entries further left were sent by the client and can be forged.
 *  - `cloudflare`: the `CF-Connecting-IP` header, for a server only reachable through Cloudflare (Tunnel or proxied DNS).
 * On Cloudflare Workers, `CF-Connecting-IP` is always used: Cloudflare sets it and it can't be forged.
 */
export type TrustProxy = { mode: 'none' } | { mode: 'hops'; hops: number } | { mode: 'cloudflare' }

export function parseTrustProxy(value: unknown): TrustProxy {
  if (value === true) return { mode: 'hops', hops: 1 }
  if (typeof value === 'number') return Number.isInteger(value) && value > 0 ? { mode: 'hops', hops: Math.min(value, 10) } : { mode: 'none' }
  if (typeof value !== 'string') return { mode: 'none' }
  const text = value.trim().toLowerCase()
  if (text === 'cloudflare') return { mode: 'cloudflare' }
  // `none` (also 0, false, no, off) is the explicit "nothing in front" the Docker image asks for.
  if (['true', 'yes', 'on'].includes(text)) return { mode: 'hops', hops: 1 }
  if (/^\d+$/.test(text)) return parseTrustProxy(Number(text))
  return { mode: 'none' }
}

export interface AddressSources {
  /** Running on Cloudflare Workers. */
  cloudflare: boolean
  trust: TrustProxy
  /** The TCP peer (Node). */
  socket?: string | null
  forwardedFor?: string | null
  cfConnectingIp?: string | null
}

/** The client's address, or null when it can't be told. */
export function pickClientIp(sources: AddressSources): string | null {
  const clean = (value: string | null | undefined) => normaliseIp(value)
  if (sources.cloudflare || sources.trust.mode === 'cloudflare') return clean(sources.cfConnectingIp) ?? clean(sources.socket)
  if (sources.trust.mode === 'hops') {
    const chain = (sources.forwardedFor ?? '').split(',').map((part) => part.trim()).filter(Boolean)
    // With N trusted proxies the last N-1 entries are proxies; the one before them is what the outermost proxy saw.
    const entry = chain[chain.length - sources.trust.hops]
    return clean(entry) ?? clean(sources.socket)
  }
  return clean(sources.socket)
}

/** Trims an address and drops the IPv4-mapped IPv6 prefix and brackets/ports; null for anything not shaped like one. */
export function normaliseIp(value: string | null | undefined): string | null {
  let ip = value?.trim()
  if (!ip) return null
  const bracketed = ip.match(/^\[([^\]]+)\](?::\d+)?$/)
  if (bracketed) ip = bracketed[1]!
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) ip = ip.slice(0, ip.lastIndexOf(':'))
  ip = ip.replace(/^::ffff:(\d{1,3}(\.\d{1,3}){3})$/i, '$1')
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return ip
  if (/^[0-9a-f:.]+$/i.test(ip) && ip.includes(':')) return ip.toLowerCase()
  return null
}

/**
 * The address as a rate-limit key: IPv4 as is, IPv6 by its /64 network, because one subscriber usually gets a whole
 * /64 and could otherwise use a fresh address for every attempt.
 */
export function addressKey(ip: string | null): string {
  if (!ip) return 'unknown'
  if (!ip.includes(':')) return ip
  const groups = expandIpv6(ip)
  return groups ? `${groups.slice(0, 4).join(':')}::/64` : ip
}

function expandIpv6(ip: string): string[] | null {
  let text = ip.split('%')[0]!
  // A trailing dotted IPv4 part (::1.2.3.4) becomes two groups.
  const v4 = text.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number) as [number, number, number, number]
    text = `${text.slice(0, v4.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail]
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null
  return groups.map((g) => g.toLowerCase().replace(/^0+(?=.)/, ''))
}

/** "Try again in 3 minutes." for a Retry-After in seconds. */
export function retryAfterText(seconds: number) {
  const minutes = Math.max(1, Math.ceil(seconds / 60))
  return `Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`
}
