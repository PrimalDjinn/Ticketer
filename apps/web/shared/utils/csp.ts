/**
 * The Content-Security-Policy of Ticketer's pages (applied by server/plugins/content-security-policy.ts).
 *
 * Scripts: only files from this host and the few inline scripts Nuxt writes into each page, allowed one by one by
 * their SHA-256 hash, plus the bot-protection provider's widget. No `eval`, no other inline script, no plugins, no
 * `<base>`, and no framing by other sites. Styles allow inline (Nuxt UI, icons and diagrams set styles at runtime).
 * Images may come from any https address, as people put them in Markdown.
 */

export type CspMode = 'enforce' | 'report-only' | 'off'

/** NUXT_CONTENT_SECURITY_POLICY: `report-only` or `off`; anything else (and unset) enforces the policy. */
export function parseCspMode(value: unknown): CspMode {
  const text = String(value ?? '')
    .trim()
    .toLowerCase()
  if (text === 'report-only' || text === 'report_only' || text === 'reportonly') return 'report-only'
  if (text === 'off' || text === 'false' || text === 'none' || text === '0' || text === 'no') return 'off'
  return 'enforce'
}

/** Where each bot-protection provider loads its script and widget from. */
const CAPTCHA_SOURCES = {
  turnstile: ['https://challenges.cloudflare.com'],
  recaptcha: [
    'https://www.google.com/recaptcha/',
    'https://www.gstatic.com/recaptcha/',
    'https://www.recaptcha.net/recaptcha/',
  ],
} as const

/**
 * The contents of the page's inline scripts that the policy has to allow (no `src`; classic, module, import map or
 * speculation rules), exactly as written, for hashing. JSON data blocks such as Nuxt's payload are not scripts and need
 * no permission.
 */
export function inlineScripts(html: string): string[] {
  const found: string[] = []
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = match[1] ?? ''
    if (/\ssrc\s*=/i.test(` ${attrs}`)) continue
    const type = /\stype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(` ${attrs}`)
    const value = (type?.[1] ?? type?.[2] ?? type?.[3] ?? '').trim().toLowerCase()
    if (
      value &&
      !['module', 'importmap', 'speculationrules'].includes(value) &&
      !/^(text|application)\/(x-)?(java|ecma)script$/.test(value)
    )
      continue
    found.push(match[2] ?? '')
  }
  return found
}

export interface CspOptions {
  /** `'sha256-…'` sources for the page's inline scripts. */
  scriptHashes: string[]
  /** The bot-protection provider in use, if any. */
  captcha?: keyof typeof CAPTCHA_SOURCES | null
}

export function contentSecurityPolicy({ scriptHashes, captcha }: CspOptions): string {
  const captchaSources = captcha ? [...CAPTCHA_SOURCES[captcha]] : []
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", ...scriptHashes, ...captchaSources],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'media-src': ["'self'", 'blob:'],
    'font-src': ["'self'", 'data:'],
    // 'self' covers this host's WebSocket (ws:/wss:) too.
    'connect-src': ["'self'", ...captchaSources],
    'frame-src': captchaSources.length ? captchaSources : ["'none'"],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'frame-ancestors': ["'self'"],
  }
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${[...new Set(sources)].join(' ')}`)
    .join('; ')
}
