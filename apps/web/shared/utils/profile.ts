// Profile rules shared by the Account page and the server (auto-imported from `shared/utils`). No imports, so the
// tests can load this file directly.

/** Usernames: the `@handle` used for mentions and the unique sign-up name. */
export const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,30}$/
export const USERNAME_HINT = 'Use 3-30 letters, numbers or underscores'

/** Longest display name accepted. */
export const DISPLAY_NAME_MAX = 60

/** Profile pictures: types and size accepted on upload. */
export const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024

/**
 * A display name as typed: spaces collapsed and trimmed; empty means "use my username". Control characters and the
 * `@` sign are refused (names show up next to `@mentions`, which use the username).
 */
export function cleanDisplayName(value: string | null | undefined): string | null {
  const cleaned = (value ?? '').replace(/\s+/g, ' ').trim()
  return cleaned || null
}

export function displayNameProblem(value: string): string | null {
  if (value.length > DISPLAY_NAME_MAX) return `Use at most ${DISPLAY_NAME_MAX} characters`
  // Control characters, zero-width and bidirectional formatting characters (they can disguise a name).
  // oxlint-disable-next-line no-control-regex -- matching control characters is the point
  if (/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/.test(value)) return 'Use letters, numbers, spaces and punctuation'
  if (value.includes('@')) return 'Leave out the @ sign'
  return null
}

const TIME_ZONE_SHAPE = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,2}$/

/**
 * An IANA time zone name (`Africa/Nairobi`, `UTC`). Checked against the runtime's list where there is one
 * (`Intl.supportedValuesOf`), else by shape and by asking `Intl.DateTimeFormat` to use it (which also accepts
 * aliases such as `US/Eastern`). Shared by the Account page, the API and reminder settings.
 */
export function isTimeZone(value: string): boolean {
  if (!value || value.length > 64) return false
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] }
  if (value === 'UTC') return true
  try {
    const list = intl.supportedValuesOf?.('timeZone')
    if (list?.length && list.includes(value)) return true
  } catch {
    // Fall through to the shape check.
  }
  if (!TIME_ZONE_SHAPE.test(value)) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

export interface DeviceInfo {
  /** "Firefox", "Chrome", "Safari", "Edge"…; "Unknown browser" when it can't be told. */
  browser: string
  /** "Windows", "macOS", "iOS", "Android", "Linux", "ChromeOS"…; null when unknown. */
  os: string | null
  mobile: boolean
}

/**
 * A rough browser and operating system from a User-Agent header, for the list of signed-in devices. Not meant to be
 * exact: browsers freeze and fake parts of the header.
 */
export function parseUserAgent(ua: string | null | undefined): DeviceInfo {
  const s = ua ?? ''
  const os = /Windows/.test(s)
    ? 'Windows'
    : /iPhone|iPad|iPod/.test(s)
      ? 'iOS'
      : /CrOS/.test(s)
        ? 'ChromeOS'
        : /Android/.test(s)
          ? 'Android'
          : /Mac OS X|Macintosh/.test(s)
            ? 'macOS'
            : /Linux|X11/.test(s)
              ? 'Linux'
              : null
  const browser = /Edg(?:e|A|iOS)?\//.test(s)
    ? 'Edge'
    : /OPR\/|Opera/.test(s)
      ? 'Opera'
      : /SamsungBrowser\//.test(s)
        ? 'Samsung Internet'
        : /Firefox\/|FxiOS\//.test(s)
          ? 'Firefox'
          : /Chrome\/|CriOS\/|Chromium\//.test(s)
            ? 'Chrome'
            : /Safari\//.test(s) && /Version\//.test(s)
              ? 'Safari'
              : /^curl\//.test(s)
                ? 'curl'
                : 'Unknown browser'
  return { browser, os, mobile: /Mobi|iPhone|iPod|Android.*Mobile/.test(s) }
}

/** "Firefox on Windows". */
export function deviceLabel(ua: string | null | undefined) {
  const { browser, os } = parseUserAgent(ua)
  return os ? `${browser} on ${os}` : browser
}
