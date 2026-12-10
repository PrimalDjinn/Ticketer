/**
 * What a workspace export contains, table by table (apps/docs/admin/export-data.md). Every table in the schema must be
 * listed here, either exported (minus the columns in `omit`, with `redact` columns replaced) or left out with the
 * reason; tests/workspace-export.test.ts fails when a table is added without a decision, or when a column that looks
 * like a secret would be exported.
 *
 * On top of the per-table rules, every exported value is scrubbed: any string encrypted with the app secret
 * (`enc:v1:…`, server/utils/secrets.ts) becomes `[redacted]`, and in `settings`, fields named like secrets (passwords,
 * keys, tokens) do too. Redacted fields keep their name, so you can see that a value was set.
 */

export const REDACTED = '[redacted]'

export type TablePolicy =
  | {
      export: true
      /** Columns (SQL names) left out of every row. */
      omit?: readonly string[]
      /** Columns (SQL names) whose value, when set, is replaced by `[redacted]`. */
      redact?: readonly string[]
    }
  | { export: false; reason: string }

const out = (reason: string): TablePolicy => ({ export: false, reason })
const all: TablePolicy = { export: true }

/** Keyed by SQL table name, in the order tables are written to the archive. */
export const EXPORT_POLICY: Record<string, TablePolicy> = {
  // People and access
  companies: all,
  users: { export: true, omit: ['password_hash'] },
  user_identities: all,
  invites: { export: true, omit: ['token_hash'] },
  account_deletions: all,
  sessions: out('Signed-in browsers: they only work on this server.'),
  totp_authenticators: out('Authenticator app secrets.'),
  recovery_codes: out('Hashes of two-factor recovery codes.'),
  passkeys: out('Passkeys only work on the server they were registered on.'),
  webauthn_challenges: out('Passkey challenges in progress.'),
  email_changes: out('Pending email changes and their link hashes.'),
  password_resets: out('Password reset link hashes.'),
  login_links: out('Single-use sign-in link hashes for integrations.'),
  api_tokens: out('Access tokens, OAuth grants and app sign-ins (hashes and refresh tokens).'),
  oauth_clients: out('OAuth client registrations of AI assistants: they only work on this server.'),
  oauth_codes: out('OAuth authorization codes in progress.'),
  push_subscriptions: out('Browser push subscriptions and their encryption keys.'),
  push_devices: out('Phone push tokens and their encryption keys.'),

  // Settings
  settings: all,

  // Support
  tickets: all,
  ticket_watchers: all,
  ticket_labels: all,
  ticket_duplicates: all,
  ticket_pages: all,
  comments: all,
  conversations: all,
  conversation_messages: all,
  conversation_reads: all,
  chats: all,
  messages: all,
  attachments: all,
  notifications: all,

  // Projects
  projects: all,
  project_statuses: all,
  project_fields: all,
  labels: all,
  tasks: all,
  task_watchers: all,
  task_labels: all,
  task_comments: all,
  task_activity: all,
  task_relations: all,
  task_field_values: all,
  external_links: all,

  // GitHub
  github_installations: all,
  project_github: all,
  task_github: all,
  github_assignee_identities: all,
  github_deliveries: out('Webhook delivery ids GitHub already sent, kept to ignore repeats.'),

  // Apps, integrations and automation
  integration_apps: { export: true, omit: ['key_hash', 'signing_secret'] },
  integration_nonces: out('Used launch-link nonces, kept to refuse replays.'),
  apps: { export: true, omit: ['signing_secret'] },
  webhooks: { export: true, omit: ['secret'] },
  webhook_deliveries: all,
  events: all,
  idempotency_keys: out('Stored API responses for retried requests.'),
  agent_sessions: all,
  agent_activities: all,
  automations: all,

  // AI
  ai_usage: all,
  ai_suggestions: all,
  ai_summaries: all,

  // Monitoring and paging
  monitors: { export: true, redact: ['headers'] },
  monitor_checks: all,
  monitor_hourly: all,
  monitor_daily: all,
  monitor_outages: all,
  alert_channels: { export: true, redact: ['config'] },
  alert_deliveries: all,
  monitor_followers: all,
  pages: all,
  page_deliveries: all,
  page_log: all,
  paging_preferences: all,
  user_channels: { export: true, redact: ['config'] },
  channel_link_codes: out('One-time codes (hashes) that link a Telegram account or confirm an ntfy topic.'),
  page_link_uses: out('Acknowledge and resolve links already used, kept to refuse reuse.'),
  inbound_deliveries: out('Telegram update ids already handled, kept to ignore repeats.'),

  // Records
  audit_log: all,

  // Housekeeping
  rate_limits: out('Rate-limit counters.'),
  workspace_exports: out('The list of exports itself.'),
}

/** The tables written to the archive, in order. */
export const EXPORTED_TABLES = Object.entries(EXPORT_POLICY)
  .filter(([, policy]) => policy.export)
  .map(([name]) => name)

/**
 * `settings` rows that are left out: control-plane token ids, one-time sign-in links and job locks (`managed.…`), and
 * the Web Push key pair (`vapid`), whose private half signs pushes to every browser.
 */
export function exportsSetting(key: string) {
  return !key.startsWith('managed.') && key !== 'vapid'
}

/** Field names inside settings values that hold secrets. */
const SECRET_FIELD = /(secret|password|private_?key|api_?key|api_?token|access_?token|auth_?token)/i

function isEncrypted(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('enc:v1:')
}

/** Replaces encrypted strings anywhere in `value`; with `secretNames`, also non-empty strings under secret-like names. */
export function scrub(value: unknown, secretNames = false): unknown {
  if (isEncrypted(value)) return REDACTED
  if (Array.isArray(value)) return value.map((item) => scrub(item, secretNames))
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const result: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      result[key] =
        secretNames && SECRET_FIELD.test(key) && typeof item === 'string' && item ? REDACTED : scrub(item, secretNames)
    }
    return result
  }
  return value
}

/**
 * One row as it goes into the archive: SQL column names, `omit` columns left out, `redact` ones replaced, everything
 * scrubbed, dates as ISO 8601. Returns null for rows that are left out (some `settings`).
 */
export function exportRow(table: string, row: Record<string, unknown>): Record<string, unknown> | null {
  const policy = EXPORT_POLICY[table]
  if (!policy?.export) return null
  if (table === 'settings' && !exportsSetting(String(row.key))) return null
  const result: Record<string, unknown> = {}
  for (const [column, value] of Object.entries(row)) {
    if (policy.omit?.includes(column)) continue
    if (policy.redact?.includes(column)) {
      result[column] = value === null || value === undefined || value === '' ? value : REDACTED
      continue
    }
    result[column] =
      value instanceof Date
        ? Number.isNaN(value.getTime())
          ? null
          : value.toISOString()
        : scrub(value, table === 'settings')
  }
  return result
}
