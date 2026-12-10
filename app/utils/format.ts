type DateLike = string | number | Date | null | undefined

export function toDate(value: DateLike) {
  return value == null ? null : new Date(value)
}

export function formatDateTime(value: DateLike) {
  const date = toDate(value)
  return date ? date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''
}

export function formatDate(value: DateLike) {
  const date = toDate(value)
  return date ? date.toLocaleDateString(undefined, { dateStyle: 'medium' }) : ''
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`
}

export function shortRef(reference: string) {
  return reference.slice(-8)
}

type BadgeColor = 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'error' | 'neutral'

export const statusMeta: Record<TicketStatus, { color: BadgeColor; icon: string; label: string }> = {
  Open: { color: 'info', icon: 'i-lucide-circle-dot', label: 'Open' },
  Pending: { color: 'warning', icon: 'i-lucide-loader-circle', label: 'Pending' },
  Resolved: { color: 'success', icon: 'i-lucide-circle-check', label: 'Resolved' },
  Closed: { color: 'neutral', icon: 'i-lucide-circle-x', label: 'Closed' },
}

export const urgencyMeta: Record<TicketUrgency, { color: BadgeColor; label: string }> = {
  Default: { color: 'neutral', label: 'Normal' },
  Urgent: { color: 'warning', label: 'Urgent' },
  Emergency: { color: 'error', label: 'Emergency' },
}

export function isImage(contentType: string) {
  return /^image\/(png|jpe?g|gif|webp|avif)$/.test(contentType)
}

export function fileIcon(contentType: string) {
  if (isImage(contentType)) return 'i-lucide-image'
  if (contentType === 'application/pdf') return 'i-lucide-file-text'
  if (contentType.startsWith('video/')) return 'i-lucide-file-video'
  if (contentType.startsWith('audio/')) return 'i-lucide-file-audio'
  if (/sheet|excel|csv/.test(contentType)) return 'i-lucide-file-spreadsheet'
  if (/zip|compressed|tar/.test(contentType)) return 'i-lucide-file-archive'
  return 'i-lucide-file'
}

/** `avatar` prop for Nuxt UI menu items and buttons: the picture, with initials as the fallback. */
export function avatarFor(person: { name: string; avatarUrl?: string | null }) {
  return { src: person.avatarUrl ?? undefined, alt: person.name, text: initials(person.name) }
}

/** What follows `@` to mention someone: their username (the display name can have spaces). */
export function mentionHandle(person: { name: string; username?: string | null }) {
  return person.username || person.name
}

export function initials(name: string) {
  return name
    .split(/[\s_]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('')
}

/** Error message from a failed $fetch, falling back to a generic one. */
export function errorMessage(error: unknown, fallback = 'Something went wrong') {
  const e = error as { data?: { message?: string; statusMessage?: string }; message?: string }
  const message = e?.data?.message || e?.data?.statusMessage
  return (message && validationMessage(message)) || message || fallback
}

interface ValidationIssue {
  code?: string
  origin?: string
  minimum?: number | bigint
  maximum?: number | bigint
  path?: (string | number)[]
  message?: string
}

/**
 * Validation errors from the server (zod issues, sent as JSON text) as a sentence people can act on, e.g.
 * "Name is required." instead of `[{"code":"too_small",…}]`. Anything else is returned as null.
 */
function validationMessage(text: string): string | null {
  if (!text.startsWith('[')) return null
  let issues: ValidationIssue[]
  try {
    issues = JSON.parse(text)
  } catch {
    return null
  }
  if (!Array.isArray(issues) || !issues.length) return null
  const sentences = issues.slice(0, 2).map((issue) => {
    const key = [...(issue.path ?? [])].reverse().find((p) => typeof p === 'string') as string | undefined
    const words = key ? key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\b(url|id|api)\b/gi, (w) => w.toUpperCase()) : 'A field'
    const field = words.replace(/^./, (c) => c.toUpperCase())
    if (issue.code === 'too_small' && issue.origin === 'string') return Number(issue.minimum) <= 1 ? `${field} is required.` : `${field} needs at least ${issue.minimum} characters.`
    if (issue.code === 'too_big' && issue.origin === 'string') return `${field} can have at most ${issue.maximum} characters.`
    if (issue.code === 'too_small' && issue.origin === 'array') return `Choose at least ${issue.minimum} for ${field.toLowerCase()}.`
    if (issue.code === 'too_big' && issue.origin === 'array') return `Choose at most ${issue.maximum} for ${field.toLowerCase()}.`
    if (issue.code === 'invalid_format' || issue.code === 'invalid_string') return `${field} isn’t valid.`
    if (issue.code === 'invalid_value') return `Choose one of the options for ${field.toLowerCase()}.`
    const detail = issue.message && !issue.message.startsWith('Invalid input') ? issue.message : 'isn’t valid'
    return issue.message && /^[A-Z]/.test(issue.message) && !issue.message.startsWith('Invalid') && !issue.message.startsWith('Too ') ? issue.message.replace(/\.?$/, '.') : `${field}: ${detail}.`
  })
  return sentences.join(' ')
}
