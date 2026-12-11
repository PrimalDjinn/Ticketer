# Export your workspace's data

This page shows admins how to download everything in the workspace as one ZIP file, and what the file contains. Use
an export to keep your own copy, to move to another server, or to load your data into other tools.

**Before you begin**

- You need the Admin role. Nobody else can start or download an export.
- An export holds every ticket, chat, task and email address in the workspace. Store it as carefully as the workspace
  itself.

## Export the workspace

1. Go to **Settings** > **Export data**.
2. Select **Export**. The page shows how far the export has got: first the data, table by table, then the files.
3. When the export shows **Ready**, select **Download**.

Small workspaces are ready within seconds. Large ones take several minutes; you can leave the page and come back. Only
one export runs at a time: selecting **Export** while one runs shows that one.

Exports stay available for 7 days, then they're deleted and show **Expired**. **Recent exports** lists the last 10.
A download link works for 15 minutes; **Download** always gets a new one.

Starting an export and downloading one are recorded in the [audit log](/admin/audit-log) as **Started a workspace
export** and **Downloaded a workspace export**.

::: tip Hosted workspace?
When your workspace is hosted by a service (managed mode), **Export data** works the same way. The service's console
can also start an export and offer the download.
:::

## What's in the file

The file is named after the time it was made, such as `20261210T120000Z-exp_01jf3k9q….zip`, and contains:

| Path                    | Contents                                                                                                                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `manifest.json`         | The format and its version, the Ticketer version, when the export ran, the last database migration, and every table with its row count, files and columns. Also the tables left out and why.                       |
| `tables/<table>.ndjson` | One file per table, one row per line as JSON. Tables with more than 5,000 rows continue in `tables/<table>.2.ndjson`, `tables/<table>.3.ndjson` and so on; `manifest.json` lists them.                             |
| `files/…`               | Every stored file: attachments, profile pictures and the logo, under the path they're stored at, such as `files/tickets/01JF…-invoice.pdf`.                                                                        |
| `files/index.json`      | Every file with its original name, type, size, and what it belongs to (`ticketId`, `commentId`, `taskId`, `messageId`, `userId` and so on). A file that was missing from storage is listed with `"missing": true`. |

In the table files:

- Keys are the database's column names, such as `created_at` and `ticket_id`.
- Times are ISO 8601 in UTC, such as `2026-12-10T12:00:00.000Z`.
- Yes-or-no columns are `true` or `false`, and JSON columns are JSON.

The export reads the workspace while people use it. Changes made while it runs may or may not be in it.

### Included

| Area                 | Tables                                                                                                                                                                                                                                        |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| People               | `users` (without passwords), `companies`, `invites` (without their links), `user_identities`, `account_deletions`                                                                                                                             |
| Support              | `tickets`, `comments` (internal notes included), `ticket_watchers`, `ticket_labels`, `ticket_duplicates`, `ticket_pages`, `conversations`, `conversation_messages`, `conversation_reads`, `chats`, `messages`, `attachments`, `notifications` |
| Projects             | `projects`, `project_statuses`, `project_fields`, `labels`, `tasks`, `task_comments`, `task_activity`, `task_relations`, `task_labels`, `task_watchers`, `task_field_values`, `external_links`                                                |
| GitHub               | `github_installations`, `project_github`, `task_github`, `github_assignee_identities`                                                                                                                                                         |
| Apps and automation  | `integration_apps`, `apps`, `webhooks`, `webhook_deliveries`, `events`, `agent_sessions`, `agent_activities`, `automations`                                                                                                                   |
| AI                   | `ai_usage`, `ai_suggestions`, `ai_summaries`                                                                                                                                                                                                  |
| Monitoring           | `monitors`, `monitor_checks`, `monitor_hourly`, `monitor_daily`, `monitor_outages`, `alert_channels`, `alert_deliveries`                                                                                                                      |
| Settings and records | `settings`, `audit_log`                                                                                                                                                                                                                       |

### Left out

Secrets never go into an export, and neither do records that only work on this server:

| Left out                                                                     | Why                                                                  |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `users.password_hash`                                                        | Password hashes                                                      |
| `invites.token_hash`                                                         | Invitation link hashes                                               |
| `integration_apps.key_hash`, `integration_apps.signing_secret`               | Integration keys and signing secrets                                 |
| `apps.signing_secret`, `webhooks.secret`                                     | Signing secrets of apps and webhooks                                 |
| `sessions`                                                                   | Signed-in browsers                                                   |
| `totp_authenticators`, `recovery_codes`                                      | Two-factor secrets and recovery code hashes                          |
| `passkeys`, `webauthn_challenges`                                            | Passkeys only work on the server they were registered on             |
| `api_tokens`, `oauth_clients`, `oauth_codes`                                 | Access tokens, OAuth grants and codes, app sign-ins                  |
| `push_subscriptions`, `push_devices`                                         | Browser and phone push tokens and their encryption keys              |
| `email_changes`, `password_resets`, `login_links`                            | Pending links and their hashes                                       |
| `integration_nonces`, `idempotency_keys`, `github_deliveries`, `rate_limits` | Short-lived records that stop replays, repeats and floods            |
| `workspace_exports`                                                          | The list of exports itself                                           |
| The `vapid` setting and `managed.…` settings                                 | The Web Push key pair; the hosting service's token records and locks |

Some values are kept with their content replaced by `[redacted]`, so you can see that they were set:

- `monitors.headers` and `alert_channels.config`, which hold keys and tokens.
- Any value stored encrypted, anywhere: for example the SMTP password, AI provider keys, the OpenID Connect client
  secret, GitHub App keys, the bot protection secret key and the paging heartbeat address.
- Fields of `settings` named like secrets (passwords, keys and tokens), even when they aren't encrypted.

After you import an export elsewhere, people set new passwords (with **Forgot password**) and set up two-factor sign-in
again, and you enter the redacted secrets again.

## What's next

- [Delete accounts and personal data](/admin/delete-accounts)
- [Review the audit log](/admin/audit-log)
- [Roles and permissions](/reference/roles)
- [Run Ticketer as a hosted service](/guide/managed-mode#export-the-workspace)
