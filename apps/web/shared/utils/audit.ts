// The audit log's actions, shared by the server (what may be stored) and Settings → Audit log (labels and filters).
// Pure: no auto-imports, so tests/audit.test.ts can load it directly.

export const AUDIT_AREAS = ['people', 'security', 'settings', 'apps', 'monitoring'] as const
export type AuditArea = (typeof AUDIT_AREAS)[number]

export const AUDIT_ACTOR_TYPES = ['person', 'app', 'automation', 'system'] as const
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number]

export const auditAreaMeta: Record<AuditArea, { label: string; icon: string }> = {
  people: { label: 'People', icon: 'i-lucide-users' },
  security: { label: 'Security', icon: 'i-lucide-shield' },
  settings: { label: 'Settings', icon: 'i-lucide-settings' },
  apps: { label: 'Apps and connections', icon: 'i-lucide-blocks' },
  monitoring: { label: 'Monitoring', icon: 'i-lucide-activity' },
}

interface AuditActionMeta {
  area: AuditArea
  label: string
  /**
   * The only data fields whose values may be stored (an allowlist). Anything else is dropped; changed settings outside
   * the list are kept as field names only, so a new secret field can never be stored by accident. A field allows its
   * nested fields too: `features` allows `features.summaries`.
   */
  fields: readonly string[]
}

const NO_FIELDS: readonly string[] = []
const MONITOR_FIELDS = ['name', 'publicName', 'group', 'type', 'method', 'statusMin', 'statusMax', 'keywordAbsent', 'timeoutMs', 'intervalSec', 'confirmAfter', 'degradedMs', 'public', 'enabled', 'channelIds', 'remindMinutes', 'severity'] as const

/** Every action that can be recorded. Adding one: pick its area, a label, and only the fields that are safe to keep. */
export const AUDIT_ACTIONS = {
  // People ------------------------------------------------------------------------------------------------------------
  'user.registered': { area: 'people', label: 'Created an account', fields: ['role', 'via'] },
  'user.role_changed': { area: 'people', label: 'Changed a role', fields: ['role'] },
  'user.deleted': { area: 'people', label: 'Deleted an account', fields: ['tickets', 'summary', 'role'] },
  'user.display_name_changed': { area: 'people', label: 'Changed someone’s display name', fields: ['displayName'] },
  'user.suspended': { area: 'people', label: 'Suspended an account', fields: ['ticketsUnassigned', 'chatsUnassigned'] },
  'user.reactivated': { area: 'people', label: 'Reactivated an account', fields: NO_FIELDS },
  'account.deleted': { area: 'people', label: 'Deleted their own account', fields: ['tickets', 'summary', 'role'] },
  'invite.created': { area: 'people', label: 'Invited someone', fields: ['role'] },
  'invite.resent': { area: 'people', label: 'Resent an invitation', fields: ['role'] },
  'invite.revoked': { area: 'people', label: 'Revoked an invitation', fields: ['role'] },
  'workspace.owner_set': { area: 'people', label: 'Hosting service set the workspace owner', fields: ['created', 'promoted'] },

  // Security ----------------------------------------------------------------------------------------------------------
  'auth.signed_in': { area: 'security', label: 'Signed in', fields: ['method', 'app', 'secondFactor'] },
  'auth.sign_in_failed': { area: 'security', label: 'Failed to sign in', fields: ['method', 'reason', 'app', 'failuresLastHour'] },
  // Codes people typed are never stored, right or wrong.
  'auth.two_factor_failed': { area: 'security', label: 'Failed the second sign-in step', fields: ['method', 'reason', 'failuresLastHour'] },
  'account.two_factor_enabled': { area: 'security', label: 'Turned on two-factor sign-in', fields: ['method'] },
  'account.two_factor_disabled': { area: 'security', label: 'Turned off two-factor sign-in', fields: NO_FIELDS },
  'account.authenticator_added': { area: 'security', label: 'Set up an authenticator app', fields: NO_FIELDS },
  'account.authenticator_removed': { area: 'security', label: 'Removed their authenticator app', fields: NO_FIELDS },
  'account.recovery_codes_regenerated': { area: 'security', label: 'Made new recovery codes', fields: NO_FIELDS },
  'account.passkey_added': { area: 'security', label: 'Added a passkey', fields: ['name', 'synced'] },
  'account.passkey_removed': { area: 'security', label: 'Removed a passkey', fields: ['name'] },
  'user.two_factor_reset': { area: 'security', label: 'Reset someone’s two-factor sign-in', fields: ['authenticator', 'passkeys'] },
  'settings.two_factor.updated': { area: 'security', label: 'Changed the two-factor requirement', fields: ['required'] },
  'account.password_changed': { area: 'security', label: 'Changed their password', fields: NO_FIELDS },
  'account.password_reset': { area: 'security', label: 'Reset their password with an email link', fields: NO_FIELDS },
  // Email addresses and usernames are personal data the log keeps after an account is deleted, so only the fact.
  'account.email_changed': { area: 'security', label: 'Changed their email address', fields: NO_FIELDS },
  'account.username_changed': { area: 'security', label: 'Changed their username', fields: NO_FIELDS },
  'account.devices_signed_out': { area: 'security', label: 'Signed out devices', fields: ['count', 'current'] },
  'user.password_reset_sent': { area: 'security', label: 'Sent someone a password reset link', fields: NO_FIELDS },
  'token.created': { area: 'security', label: 'Created an access token', fields: ['name', 'prefix', 'scopes', 'expiresAt'] },
  'token.revoked': { area: 'security', label: 'Revoked an access token', fields: ['name', 'prefix', 'scopes', 'owner'] },
  'oauth.authorized': { area: 'security', label: 'Connected an app or assistant', fields: ['client', 'scopes'] },
  'settings.api.updated': { area: 'security', label: 'Changed access token settings', fields: ['enabled'] },
  'settings.signup.updated': { area: 'security', label: 'Changed who can sign up', fields: ['signup'] },
  'settings.oidc.updated': {
    area: 'security',
    label: 'Changed single sign-on',
    fields: ['enabled', 'issuer', 'clientId', 'name', 'scopes', 'defaultRole', 'groupsClaim', 'roleGroups', 'only'],
  },
  'settings.captcha.updated': { area: 'security', label: 'Changed bot protection', fields: ['provider', 'siteKey'] },
  'workspace.export_started': { area: 'security', label: 'Started a workspace export', fields: ['via'] },
  'workspace.export_downloaded': { area: 'security', label: 'Downloaded a workspace export', fields: ['via'] },

  // Settings ----------------------------------------------------------------------------------------------------------
  'settings.ai.updated': {
    area: 'settings',
    label: 'Changed AI settings',
    fields: ['enabled', 'provider', 'model', 'baseUrl', 'cloudflareAccountId', 'classifier', 'features', 'triage', 'limits'],
  },
  'settings.mail.updated': { area: 'settings', label: 'Changed email settings', fields: ['from', 'host', 'port', 'security', 'user'] },
  'settings.branding.updated': { area: 'settings', label: 'Changed branding', fields: ['name', 'accent', 'website'] },
  'settings.branding.logo_changed': { area: 'settings', label: 'Uploaded a logo', fields: NO_FIELDS },
  'settings.branding.logo_removed': { area: 'settings', label: 'Removed the logo', fields: NO_FIELDS },
  'settings.reminders.updated': { area: 'settings', label: 'Changed due-date reminders', fields: ['enabled', 'hour', 'timeZone'] },
  'settings.push.updated': { area: 'settings', label: 'Changed what phone pushes contain', fields: ['content'] },
  'settings.reminders.sent': { area: 'settings', label: 'Sent due reminders now', fields: ['tasks', 'people', 'skipped'] },
  'settings.github.updated': { area: 'settings', label: 'Changed the GitHub App', fields: ['appId', 'slug', 'owner', 'htmlUrl'] },
  'settings.github.created': { area: 'settings', label: 'Created the GitHub App', fields: ['appId', 'slug', 'owner', 'htmlUrl'] },
  'settings.github.removed': { area: 'settings', label: 'Removed the GitHub App', fields: ['appId', 'slug'] },
  'settings.github.installations_refreshed': { area: 'settings', label: 'Refreshed GitHub installations', fields: ['count'] },
  'automation.created': { area: 'settings', label: 'Created an automation', fields: ['name', 'enabled', 'trigger'] },
  'automation.updated': { area: 'settings', label: 'Changed an automation', fields: ['name', 'enabled', 'trigger'] },
  'automation.enabled': { area: 'settings', label: 'Turned an automation on', fields: NO_FIELDS },
  'automation.disabled': { area: 'settings', label: 'Turned an automation off', fields: NO_FIELDS },
  'automation.deleted': { area: 'settings', label: 'Deleted an automation', fields: ['trigger'] },

  // Apps and connections ----------------------------------------------------------------------------------------------
  'app.installed': { area: 'apps', label: 'Installed an app', fields: ['kind', 'scopes', 'manifestUrl'] },
  'app.enabled': { area: 'apps', label: 'Turned an app on', fields: NO_FIELDS },
  'app.disabled': { area: 'apps', label: 'Turned an app off', fields: NO_FIELDS },
  'app.scopes_approved': { area: 'apps', label: 'Approved an app’s new access', fields: ['scopes'] },
  'app.manifest_refreshed': { area: 'apps', label: 'Refreshed an app’s manifest', fields: ['scopes', 'pendingScopes'] },
  'app.secret_rotated': { area: 'apps', label: 'Replaced an app’s signing secret', fields: NO_FIELDS },
  'app.token_rotated': { area: 'apps', label: 'Replaced an app’s token', fields: NO_FIELDS },
  'app.uninstalled': { area: 'apps', label: 'Uninstalled an app', fields: ['kind'] },
  'integration.created': { area: 'apps', label: 'Added an integration', fields: ['name', 'allowedOrigins', 'landing', 'canProvision', 'canDelete', 'enabled'] },
  'integration.updated': { area: 'apps', label: 'Changed an integration', fields: ['name', 'allowedOrigins', 'landing', 'canProvision', 'canDelete', 'enabled'] },
  'integration.credentials_rotated': { area: 'apps', label: 'Replaced an integration’s key and secret', fields: NO_FIELDS },
  'integration.deleted': { area: 'apps', label: 'Deleted an integration', fields: NO_FIELDS },
  // Webhook addresses can carry tokens (many services put one in the path), so only their names are kept.
  'webhook.created': { area: 'apps', label: 'Added a webhook', fields: ['name', 'events', 'includeNotes', 'includeEmails'] },
  'webhook.updated': { area: 'apps', label: 'Changed a webhook', fields: ['name', 'events', 'includeNotes', 'includeEmails', 'enabled'] },
  'webhook.secret_rotated': { area: 'apps', label: 'Replaced a webhook’s signing secret', fields: NO_FIELDS },
  'webhook.deleted': { area: 'apps', label: 'Deleted a webhook', fields: NO_FIELDS },

  // Monitoring --------------------------------------------------------------------------------------------------------
  // Monitor addresses and headers, and alert channel settings, can carry credentials: changed field names only.
  'monitor.created': {
    area: 'monitoring',
    label: 'Added a monitor',
    fields: MONITOR_FIELDS,
  },
  'monitor.updated': {
    area: 'monitoring',
    label: 'Changed a monitor',
    fields: MONITOR_FIELDS,
  },
  'monitor.deleted': { area: 'monitoring', label: 'Deleted a monitor', fields: NO_FIELDS },
  'alert_channel.created': { area: 'monitoring', label: 'Added an alert channel', fields: ['name', 'type', 'enabled', 'tickets', 'contentLevel'] },
  'alert_channel.updated': { area: 'monitoring', label: 'Changed an alert channel', fields: ['name', 'enabled', 'tickets', 'contentLevel'] },
  // The heartbeat address can carry a token: recorded as changed, never its value.
  'settings.paging.updated': {
    area: 'monitoring',
    label: 'Changed paging settings',
    fields: [
      'guestTickets',
      'customerPerHour',
      'customerPerDay',
      'customersPerHour',
      'heartbeat',
      'heartbeatMethod',
      'remindCriticalMinutes',
      'remindUrgentMinutes',
      'escalation',
      'escalateMinutes',
      'personalStandard',
      'linksWithoutSignIn',
      'ntfyServer',
    ],
  },
  // The bot token and webhook secret are never recorded: the bot's username only.
  'settings.paging.telegram_connected': { area: 'monitoring', label: 'Connected the Telegram bot for paging', fields: ['username'] },
  'settings.paging.telegram_removed': { area: 'monitoring', label: 'Removed the Telegram bot for paging', fields: ['username'] },
  'paging.link_removed': { area: 'monitoring', label: 'Unlinked someone’s paging channel', fields: ['provider'] },
  'alert_channel.deleted': { area: 'monitoring', label: 'Deleted an alert channel', fields: NO_FIELDS },
} as const satisfies Record<string, AuditActionMeta>

export type AuditAction = keyof typeof AUDIT_ACTIONS
export const AUDIT_ACTION_NAMES = Object.keys(AUDIT_ACTIONS) as AuditAction[]

/** The actions in an area, for filtering. */
export function auditActionsIn(area: AuditArea): AuditAction[] {
  return AUDIT_ACTION_NAMES.filter((name) => AUDIT_ACTIONS[name].area === area)
}

/** What an entry's `data` holds: field names that changed, safe values before and after, and action-specific details. */
export interface AuditData {
  changed?: string[]
  before?: Record<string, unknown>
  after?: Record<string, unknown>
  [key: string]: unknown
}

const MAX_STRING = 500
const MAX_ARRAY = 50
const MAX_DEPTH = 4

function allowed(fields: readonly string[], key: string) {
  return fields.some((field) => key === field || key.startsWith(`${field}.`))
}

/** A JSON-safe copy with long strings and lists cut short. */
function clip(value: unknown, depth = 0): unknown {
  if (value === undefined) return null
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value
  if (value instanceof Date) return value.toISOString()
  if (depth >= MAX_DEPTH) return '…'
  if (Array.isArray(value)) return value.slice(0, MAX_ARRAY).map((item) => clip(item, depth + 1))
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clip(v, depth + 1)]))
  return null
}

function pick(record: unknown, fields: readonly string[]) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return undefined
  const kept = Object.entries(record).filter(([key]) => allowed(fields, key))
  return kept.length ? Object.fromEntries(kept.map(([key, value]) => [key, clip(value)])) : undefined
}

/**
 * Keeps only what the action's allowlist names: `changed` (field names, never values) always; `before`, `after` and
 * other details only for allowlisted fields. Unknown actions keep nothing but `changed`.
 */
export function redactAuditData(action: string, data: AuditData | null | undefined): AuditData {
  const meta = (AUDIT_ACTIONS as Record<string, AuditActionMeta>)[action]
  const fields = meta?.fields ?? []
  if (!data) return {}
  const out: AuditData = {}
  if (Array.isArray(data.changed)) {
    const names = data.changed.filter((name): name is string => typeof name === 'string').map((name) => name.slice(0, 100))
    if (names.length) out.changed = [...new Set(names)].slice(0, 100)
  }
  const before = pick(data.before, fields)
  const after = pick(data.after, fields)
  if (before) out.before = before
  if (after) out.after = after
  for (const [key, value] of Object.entries(data)) {
    if (key === 'changed' || key === 'before' || key === 'after' || value === undefined) continue
    if (allowed(fields, key)) out[key] = clip(value)
  }
  return out
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)
}

/** Flattens nested objects to dotted keys: `{ features: { triage: true } }` → `{ 'features.triage': true }`. */
function flatten(value: Record<string, unknown>, prefix = '', out: Record<string, unknown> = {}) {
  for (const [key, item] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (isPlainObject(item) && Object.keys(item).length) flatten(item, path, out)
    else out[path] = item
  }
  return out
}

/**
 * The fields that differ between two versions of a setting or record, with their values before and after. Pass the
 * result to `audit()`: values outside the action's allowlist are dropped there, leaving only the field names.
 */
export function auditChanges(before: Record<string, unknown> | null | undefined, after: Record<string, unknown> | null | undefined): AuditData {
  const a = flatten(before ?? {})
  const b = flatten(after ?? {})
  const changed: string[] = []
  const was: Record<string, unknown> = {}
  const now: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[key] ?? null
    const y = b[key] ?? null
    if (JSON.stringify(x) === JSON.stringify(y)) continue
    changed.push(key)
    was[key] = x
    now[key] = y
  }
  return { changed, before: was, after: now }
}
