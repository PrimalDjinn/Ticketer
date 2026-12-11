# Run Tenzi as a hosted service (managed mode)

This page is for operators of a hosted service that runs one Tenzi workspace per team, created and billed from a
control plane of their own. It covers the environment variables, the signed plan document, the owner bootstrap call,
the usage, scheduled-run and export calls, and how files are stored.

::: tip Self-hosting? Skip this page
You never need any of this to run Tenzi yourself. Without `NUXT_MANAGED`, Tenzi has no plans and no limits,
every feature is on, and every setting is yours to change.
:::

## Before you begin

- A deployment per workspace: its own Worker (for example through Cloudflare Workers for Platforms), D1 database and
  Durable Objects, or its own Node process and database. Several workspaces may share one R2 bucket. On Workers for
  Platforms, something that calls each workspace every minute to run its scheduled jobs (see
  [Run the scheduled jobs](#run-the-scheduled-jobs)).
- An Ed25519 key pair for the control plane. Keep the private key in the control plane only; each workspace gets the
  public key.
- A unique workspace ID per workspace: 1 to 64 letters, digits, `-` or `_`, such as `ws_01jf3k9q`.

## What managed mode changes

| Area                       | Self-hosted        | Managed                                                                                          |
| -------------------------- | ------------------ | ------------------------------------------------------------------------------------------------ |
| Limits                     | None               | From the signed plan: seats, viewers, monitors, AI credits, storage, alert channels, automations |
| **Settings** > **Plan**    | Not shown          | First in **Settings**, under **Plan & usage**: plan name, usage against each limit, and **Manage plan** (opens your console) |
| First account              | Becomes the admin  | Gets no special role; the control plane creates the owner                                        |
| **Settings** > **Email**   | Editable           | Read-only: mail goes through `NUXT_MAIL_*` or the `EMAIL` binding you provide                    |
| **Settings** > **AI**      | Editable           | The provider and keys are yours (read-only) unless the plan has the `byoAiKey` feature           |
| **Settings** > **Sign-in** | Editable           | "Sign in with _your service_" is preset and locked; access rules stay editable                   |
| Export the workspace       | **Export data**    | **Export data**, and your control plane can start an export (see below)                          |
| Delete the workspace       | Not applicable     | **Settings** > **Plan** links to your console                                                    |
| File storage               | Pathnames as given | New files are stored under `<workspace ID>/`                                                     |

Limits only stop adding things. People can always read, change and delete what they have, even over a limit.

## Environment variables

| Variable                          | Description                                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NUXT_MANAGED`                    | `true` turns managed mode on.                                                                                                                    |
| `NUXT_WORKSPACE_ID`               | This workspace's ID. Must match `workspaceId` in every signed document, and prefixes every new file.                                             |
| `NUXT_ENTITLEMENTS`               | The plan: a compact JWS signed by the control plane (see below).                                                                                 |
| `NUXT_ENTITLEMENTS_PUBLIC_KEY`    | The control plane's Ed25519 public key: the raw 32 bytes in base64url, or a PEM `PUBLIC KEY` block. Separate several keys with commas to rotate. |
| `NUXT_MANAGED_NAME`               | Your service's name, shown as "Managed by _name_" and on the sign-in button. Default: `your hosting provider`.                                   |
| `NUXT_MANAGED_CONSOLE_URL`        | Where admins manage the plan, export or delete the workspace, such as `https://console.example.com/workspaces/ws_01jf3k9q`.                      |
| `NUXT_MANAGED_OIDC_ISSUER`        | Issuer of your OpenID Connect provider, for "Sign in with _your service_". Optional.                                                             |
| `NUXT_MANAGED_OIDC_CLIENT_ID`     | This workspace's client ID at that provider.                                                                                                     |
| `NUXT_MANAGED_OIDC_CLIENT_SECRET` | Its client secret.                                                                                                                               |
| `NUXT_MANAGED_OIDC_NAME`          | The sign-in button's name. Default: `NUXT_MANAGED_NAME`.                                                                                         |

Also set the usual variables for each workspace, such as `NUXT_APP_SECRET`, `NUXT_SITE_URL` and `NUXT_MAIL_FROM`; see
[Environment variables](/reference/environment-variables). Register `https://<workspace address>/auth/oidc/callback` as
the redirect URI of each workspace's client.

## The plan document

`NUXT_ENTITLEMENTS` is a compact JWS (`header.payload.signature`, each part base64url) signed with Ed25519.

The header must be:

```json
{ "alg": "EdDSA", "typ": "ticketer-entitlements+jws" }
```

The `typ` values on this page start with `ticketer`, the project's former name. They stay the same so that control
planes that already sign documents keep working.

The payload:

```json
{
  "workspaceId": "ws_01jf3k9q",
  "plan": { "id": "team", "name": "Team" },
  "limits": {
    "seats": 10,
    "viewers": 25,
    "monitors": 20,
    "monitorMinIntervalSec": 60,
    "aiCreditsPerMonth": 2000,
    "storageBytes": 10737418240,
    "alertChannels": 5,
    "automations": 25
  },
  "features": { "customDomain": true, "byoAiKey": false },
  "iat": 1765000000,
  "exp": 1767592000
}
```

| Field                          | Description                                                                                                                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `workspaceId`                  | Must equal `NUXT_WORKSPACE_ID`.                                                                                                                                                                                                                              |
| `plan.id`, `plan.name`         | Your plan's ID and the name people see, up to 64 characters each.                                                                                                                                                                                            |
| `limits.seats`                 | Admins and members together. Suspended people and apps' bot accounts don't count.                                                                                                                                                                            |
| `limits.viewers`               | Viewers.                                                                                                                                                                                                                                                     |
| `limits.monitors`              | Uptime monitors, enabled or paused.                                                                                                                                                                                                                          |
| `limits.monitorMinIntervalSec` | The shortest check interval, in seconds. Existing monitors with a shorter interval run at this one.                                                                                                                                                          |
| `limits.aiCreditsPerMonth`     | AI per calendar month (UTC). One credit is 1,000 tokens, input plus output.                                                                                                                                                                                  |
| `limits.storageBytes`          | Bytes of attachments stored.                                                                                                                                                                                                                                 |
| `limits.alertChannels`         | Monitoring alert channels.                                                                                                                                                                                                                                   |
| `limits.automations`           | Automations.                                                                                                                                                                                                                                                 |
| `features`                     | Flags, absent meaning off. Tenzi reads `byoAiKey`: the workspace may use its own AI provider and keys, and calls made with its own API key don't use credits. Other flags, such as `customDomain`, are shown in **Settings** > **Plan** for your own use. |
| `iat`, `exp`                   | Issued and expiry times, in seconds since the epoch.                                                                                                                                                                                                         |

A missing or `null` limit means no limit. Unknown fields are ignored, so you can add fields before Tenzi reads
them.

### Renewing and changing the plan

Tenzi reads the document from the environment. To change the plan or renew it before `exp`, update
`NUXT_ENTITLEMENTS` on the workspace (a new Worker version, or a restart on Node). The workspace checks the document
again at least once a minute.

### When the document can't be used

| Situation                                                                                                                         | What happens                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Valid                                                                                                                             | The plan applies.                                                            |
| Past `exp`, by up to 7 days                                                                                                       | The plan still applies; admins see **Your plan needs renewing** in Settings. |
| Missing, wrong signature, another workspace's, malformed, more than 7 days past `exp`, or `iat` more than 5 minutes in the future | The unverified plan applies; admins see **Your plan could not be verified**. |

The unverified plan allows 3 seats, 3 viewers, 3 monitors checking every 5 minutes at most, 1 GB of files, 1 alert
channel, 3 automations and no AI, with every feature flag off. Nobody loses access and nothing is deleted: it only
limits adding more until a valid document arrives.

## Create the workspace owner

The first account in a managed workspace isn't made an admin. Your control plane creates the owner instead:

1. Sign an owner token: a compact JWS with the header `{ "alg": "EdDSA", "typ": "ticketer-owner-bootstrap+jws" }`, signed
   with the same key as the plan, and this payload:

   ```json
   {
     "workspaceId": "ws_01jf3k9q",
     "jti": "own_6f1c2b0e9d7a4c3b",
     "email": "jane@example.com",
     "username": "jane",
     "displayName": "Jane Doe",
     "iat": 1765000000,
     "exp": 1765000600
   }
   ```

   | Field         | Description                                                                                                                   |
   | ------------- | ----------------------------------------------------------------------------------------------------------------------------- |
   | `workspaceId` | Must equal `NUXT_WORKSPACE_ID`.                                                                                               |
   | `jti`         | 16 to 128 characters, unique per token. Each token works once.                                                                |
   | `email`       | The owner's email.                                                                                                            |
   | `username`    | Optional: 3 to 30 letters, digits or `_`. A free username is derived from it (or from the email) when the account is created. |
   | `displayName` | Optional: the name shown, up to 200 characters.                                                                               |
   | `iat`, `exp`  | Seconds since the epoch. `exp` must be in the future and at most 15 minutes after `iat`.                                      |

2. Send it to the workspace:

   ```http
   POST https://tickets.example.com/api/managed/owner
   Content-Type: application/json

   { "token": "<the owner token>" }
   ```

3. Send the owner's browser to `signInUrl` from the answer:

   ```json
   {
     "userId": "01JF3KA2Q9W8R7T6Y5U4I3O2P1",
     "email": "jane@example.com",
     "username": "jane",
     "created": true,
     "promoted": false,
     "signInUrl": "https://tickets.example.com/auth/managed/9f2c…",
     "expiresAt": "2026-12-10T12:10:00.000Z"
   }
   ```

What the call does:

- No account uses the email: it creates one as an admin, without a password, whatever the plan's seats.
- An account uses it: it makes that account an admin (`promoted: true` when it wasn't). Use this to recover access or
  hand a workspace over.
- Either way it returns a sign-in link that works once, within 10 minutes. The link signs the owner in and opens the
  home page. Send the browser there directly; don't email it.
- The link doesn't ask for a second factor, even if the owner turned on
  [two-factor sign-in](/admin/two-factor): your control plane authenticated them, as an integration does for its login
  links. Require your own two-factor before you call this endpoint. Changing their two-factor settings afterwards still
  asks for their password.

The owner can set a password with **Forgot password**, or use "Sign in with _your service_". The call is recorded in
**Settings** > **Audit log** as **Hosting service set the workspace owner**.

| Status | `data.code`     | Meaning                                                                                            |
| ------ | --------------- | -------------------------------------------------------------------------------------------------- |
| 200    |                 | Done.                                                                                              |
| 400    |                 | The body isn't `{ "token": "…" }`.                                                                 |
| 401    | `invalid_token` | Bad signature, wrong `typ`, another workspace, expired, or too long-lived. The message says which. |
| 404    |                 | The workspace isn't in managed mode.                                                               |
| 409    | `token_used`    | This `jti` was used before. Sign a new token.                                                      |
| 409    | `suspended`     | The account with this email is suspended in the workspace.                                         |
| 409    | `not_a_person`  | The email belongs to an app's bot account.                                                         |
| 429    |                 | Too many refused tokens from this address. Wait a few minutes.                                     |

## Calls from the control plane

More endpoints let your control plane read a workspace's usage, run its scheduled jobs and export its data. They're
only there in managed mode (`404` otherwise) and all take a control token in the `Authorization` header.

### Control tokens

A control token is a compact JWS signed with the same key as the plan, with this header:

```json
{ "alg": "EdDSA", "typ": "ticketer-control+jws" }
```

and this payload:

```json
{
  "workspaceId": "ws_01jf3k9q",
  "aud": "cron",
  "schedule": "* * * * *",
  "jti": "ctl_4b9e2f71c0a85d36",
  "iat": 1765000000,
  "exp": 1765000120
}
```

| Field         | Description                                                                                                                                                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspaceId` | Must equal `NUXT_WORKSPACE_ID`.                                                                                                                                                                                         |
| `aud`         | What the token is for: `usage` for `GET /api/managed/usage`, `cron` for `POST /api/managed/cron`, `export` for `POST /api/managed/export` and `GET /api/managed/export/<id>`. A token works only for its own endpoints. |
| `schedule`    | `cron` only: `* * * * *` (the jobs that run every minute) or `0 * * * *` (the hourly ones).                                                                                                                             |
| `jti`         | 16 to 128 characters, unique per token. Each token works once.                                                                                                                                                          |
| `iat`, `exp`  | Seconds since the epoch. `exp` must be in the future and at most 5 minutes after `iat`.                                                                                                                                 |

Sign a new token for every call and send it as:

```http
Authorization: Bearer <the control token>
```

Errors common to these endpoints:

| Status | `data.code`     | Meaning                                                                                                                                                                                                                                                                                                       |
| ------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401    | `missing_token` | No `Authorization: Bearer` header.                                                                                                                                                                                                                                                                            |
| 401    | `invalid_token` | Bad signature, wrong `typ` or `aud`, another workspace, expired, too long-lived, issued in the future, or a malformed payload (such as an unknown `schedule`). The message says which, and `data.reason` is one of `key`, `signature`, `payload`, `workspace`, `audience`, `future`, `expired` or `lifetime`. |
| 404    |                 | The workspace isn't in managed mode.                                                                                                                                                                                                                                                                          |
| 409    | `token_used`    | This `jti` was used before. Sign a new token.                                                                                                                                                                                                                                                                 |
| 429    |                 | Too many refused tokens from this address. Wait a few minutes.                                                                                                                                                                                                                                                |

### Read usage

`GET /api/managed/usage`, with a token whose `aud` is `usage`, answers what the workspace uses against its plan, for
example to keep a seat-based subscription in step:

```json
{
  "workspaceId": "ws_01jf3k9q",
  "measuredAt": "2026-12-10T12:00:00.000Z",
  "plan": { "id": "team", "status": "active" },
  "seats": 8,
  "viewers": 3,
  "monitors": 12,
  "alertChannels": 2,
  "automations": 5,
  "storageBytes": 524288000,
  "aiCreditsThisMonth": 340,
  "pendingInvitations": { "admin": 0, "member": 2, "viewer": 1, "external": 0 }
}
```

| Field                                      | Description                                                                                                                                                                |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plan.id`, `plan.status`                   | The plan in force and its state: `active`, `grace` (past `exp`, still applying) or `unverified` (see [When the document can't be used](#when-the-document-can-t-be-used)). |
| `seats`                                    | Admins and members. Suspended people and apps' bot accounts don't count, as for `limits.seats`.                                                                            |
| `viewers`                                  | Viewers, not suspended.                                                                                                                                                    |
| `monitors`, `alertChannels`, `automations` | How many exist.                                                                                                                                                            |
| `storageBytes`                             | Bytes of attachments stored (the running total; see [File storage](#file-storage)).                                                                                        |
| `aiCreditsThisMonth`                       | AI credits used this calendar month (UTC).                                                                                                                                 |
| `pendingInvitations`                       | Unanswered invitations that haven't expired, by the role they offer. When people invite admins or members, Tenzi counts these against `limits.seats`.                   |

The answer holds counts only: no names, emails or content.

### Run the scheduled jobs

Tenzi has jobs that run every minute (webhook retries, uptime checks, workspace exports in progress) and every hour (due-date reminders and
tidying up). On Node, and on a Worker with cron triggers, they run by themselves. On **Workers for Platforms**, user
Workers in a dispatch namespace have no cron triggers, so **the dispatch Worker or the control plane must call
`POST /api/managed/cron` for every workspace every minute (`* * * * *`) and every hour (`0 * * * *`)**. Without these
calls, monitors aren't checked, failed webhooks aren't retried and reminders aren't sent.

Send a token whose `aud` is `cron`, with the `schedule` to run, and no body:

```http
POST https://tickets.example.com/api/managed/cron
Authorization: Bearer <the control token>
```

The call runs the same tasks, in the same way, as the Worker's cron trigger for that expression, waits for them, and
answers:

```json
{
  "schedule": "* * * * *",
  "ran": true,
  "ok": true,
  "startedAt": "2026-12-10T12:00:00.112Z",
  "finishedAt": "2026-12-10T12:00:01.468Z",
  "tasks": [
    { "name": "webhooks:deliver", "ok": true, "durationMs": 41, "result": { "attempted": 0 }, "error": null },
    {
      "name": "monitors:check",
      "ok": true,
      "durationMs": 1350,
      "result": { "checked": 4, "changes": 0 },
      "error": null
    },
    {
      "name": "exports:run",
      "ok": true,
      "durationMs": 3,
      "result": { "steps": 0, "finished": 0, "failed": 0 },
      "error": null
    }
  ]
}
```

| Field            | Description                                                                                   |
| ---------------- | --------------------------------------------------------------------------------------------- |
| `ran`            | `false` when the call was skipped because the same schedule started too recently (see below). |
| `ok`             | `false` when any task failed; the others still ran.                                           |
| `tasks[].result` | What the task reported: counts only.                                                          |
| `tasks[].error`  | Why the task failed, or `null`.                                                               |

Runs of one schedule never overlap, and a schedule doesn't run twice in quick succession:

| Situation                                                                                    | Answer                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A run of the same schedule is in progress                                                    | `409` with `data.code` `running`, `data.startedAt` and a `Retry-After` header. A run that hasn't finished after 5 minutes (every minute) or 15 minutes (hourly) no longer blocks the next. |
| The same schedule started less than 45 seconds ago (every minute) or 45 minutes ago (hourly) | `200` with `{ "schedule": "* * * * *", "ran": false, "reason": "too_soon", "lastStartedAt": "…" }`. Nothing ran.                                                                           |

Other schedules aren't affected: an hourly run can start while a minute run is in progress.

## Export the workspace

Your control plane can export everything in a workspace: the same ZIP file admins get from **Settings** > **Export
data** (see [Export your workspace's data](/admin/export-data) for what it contains and leaves out). Sign a token with
`aud` `export` for each call.

1. Start the export:

   ```http
   POST https://tickets.example.com/api/managed/export
   Authorization: Bearer <the control token>
   ```

   ```json
   { "exportId": "exp_01jf3k9q8w7r6t5y4u3i2o1p0a", "created": true, "status": "queued" }
   ```

   The answer is `201` for a new export. If one is already running, whoever started it, the answer is `200` with that
   export's ID and `created: false`.

2. Check on it, with a new token each time, every few seconds:

   ```http
   GET https://tickets.example.com/api/managed/export/exp_01jf3k9q8w7r6t5y4u3i2o1p0a
   Authorization: Bearer <the control token>
   ```

   ```json
   {
     "exportId": "exp_01jf3k9q8w7r6t5y4u3i2o1p0a",
     "status": "done",
     "progress": {
       "phase": "done",
       "tablesDone": 58,
       "tablesTotal": 58,
       "rows": 48210,
       "files": 312,
       "bytes": 734003200
     },
     "size": 734003200,
     "error": null,
     "createdAt": "2026-12-10T12:00:00.000Z",
     "finishedAt": "2026-12-10T12:04:31.000Z",
     "expiresAt": "2026-12-17T12:04:31.000Z",
     "fileName": "20261210T120000Z-exp_01jf3k9q8w7r6t5y4u3i2o1p0a.zip",
     "download": {
       "url": "https://tickets.example.com/exports/exp_01jf3k9q8w7r6t5y4u3i2o1p0a/20261210T120000Z-exp_01jf3k9q8w7r6t5y4u3i2o1p0a.zip?t=…",
       "expiresAt": "2026-12-10T12:19:31.000Z"
     },
     "key": "ws_01jf3k9q/exports/20261210T120000Z-exp_01jf3k9q8w7r6t5y4u3i2o1p0a.zip"
   }
   ```

3. When `status` is `done`, send the person's browser to `download.url`, or fetch it yourself. The link works for 15
   minutes without signing in; ask again for a new one. The file is also in the bucket under `key`, inside the
   workspace's prefix, if your control plane reads the bucket directly.

| Field      | Description                                                                                               |
| ---------- | --------------------------------------------------------------------------------------------------------- |
| `status`   | `queued`, `running`, `done`, `failed` (see `error`) or `expired` (deleted after 7 days).                  |
| `progress` | `phase` is `queued`, `tables`, `files`, `finishing` or `done`; `bytes` is the size of the archive so far. |
| `download` | `null` until `status` is `done`, and after the export expires.                                            |
| `key`      | The archive's key in the bucket, or `null` when there's no download.                                      |

To find the export in progress or the latest ones, for example after your console restarts,
`GET /api/managed/export` (also `aud` `export`) answers `{ "exports": [ … ] }`: the last 10, newest first, each with
the fields above.

An unknown export ID answers `404` with `data.code` `not_found`. Starting and downloading are recorded in the audit
log, by **Hosting service**.

The export runs in steps of about 20 seconds on Workers: the first starts at once, and the every-minute scheduled jobs
carry it on. **On Workers for Platforms, keep calling `POST /api/managed/cron` every minute, or exports don't finish.**

## Limits people meet

When adding something would go past a limit, Tenzi answers `402` with a message such as "The Team plan includes 10
seats (admins and members). An admin can change the plan in Settings → Plan." and this `data`:

```json
{ "code": "plan_limit", "limit": "seats", "plan": "Team", "max": 10, "current": 10 }
```

| `limit`                 | Checked when                                                                                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `seats`                 | Inviting an admin or member (unanswered invitations count), resending an expired invitation, accepting one, signing up or signing in with single sign-on as one, changing someone's role to admin or member, reactivating a suspended admin or member |
| `viewers`               | The same, for viewers                                                                                                                                                                                                                                 |
| `monitors`              | Adding a monitor                                                                                                                                                                                                                                      |
| `monitorMinIntervalSec` | Adding a monitor, or changing a monitor's interval                                                                                                                                                                                                    |
| `aiCredits`             | Any AI call: summaries, writing help, triage                                                                                                                                                                                                          |
| `storageBytes`          | Uploading attachments                                                                                                                                                                                                                                 |
| `alertChannels`         | Adding an alert channel                                                                                                                                                                                                                               |
| `automations`           | Adding an automation                                                                                                                                                                                                                                  |

Settings the service controls answer `403` with `data.code` `managed_setting`.

Admins see a banner in Settings when a limit is reached, or 90% used. **Settings** > **Plan** never shows prices: its
**Manage plan** button opens `NUXT_MANAGED_CONSOLE_URL`.

## File storage

In managed mode, every new file (attachments, profile pictures, the logo) is stored under the workspace ID:
`ws_01jf3k9q/tickets/…`. The stored pathname includes the prefix and is used as-is to read and delete, so files
stored before managed mode was turned on keep working. To remove a workspace's files from a shared bucket, delete
everything under its prefix.

Storage used is a running total of attachment sizes, recounted from the database once a day.

## What's next

- [Export your workspace's data](/admin/export-data)
- [Environment variables](/reference/environment-variables)
- [Deploy to Cloudflare](/guide/deploy-cloudflare)
- [Set up single sign-on](/admin/single-sign-on)
