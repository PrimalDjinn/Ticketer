# Run Ticketer as a hosted service (managed mode)

This page is for operators of a hosted service that runs one Ticketer workspace per team, created and billed from a
control plane of their own. It covers the environment variables, the signed plan document, the owner bootstrap call
and how files are stored.

::: tip Self-hosting? Skip this page
You never need any of this to run Ticketer yourself. Without `NUXT_MANAGED`, Ticketer has no plans and no limits,
every feature is on, and every setting is yours to change.
:::

## Before you begin

- A deployment per workspace: its own Worker (for example through Cloudflare Workers for Platforms), D1 database and
  Durable Objects, or its own Node process and database. Several workspaces may share one R2 bucket.
- An Ed25519 key pair for the control plane. Keep the private key in the control plane only; each workspace gets the
  public key.
- A unique workspace ID per workspace: 1 to 64 letters, digits, `-` or `_`, such as `ws_01jf3k9q`.

## What managed mode changes

| Area | Self-hosted | Managed |
| --- | --- | --- |
| Limits | None | From the signed plan: seats, viewers, monitors, AI credits, storage, alert channels, automations |
| **Settings** > **Plan** | Not shown | Plan name, usage against each limit, and **Manage plan** (opens your console) |
| First account | Becomes the admin | Gets no special role; the control plane creates the owner |
| **Settings** > **Email** | Editable | Read-only: mail goes through `NUXT_MAIL_*` or the `EMAIL` binding you provide |
| **Settings** > **AI** | Editable | The provider and keys are yours (read-only) unless the plan has the `byoAiKey` feature |
| **Settings** > **Sign-in** | Editable | "Sign in with *your service*" is preset and locked; access rules stay editable |
| Export or delete the workspace | Not applicable | **Settings** > **Plan** links to your console |
| File storage | Pathnames as given | New files are stored under `<workspace ID>/` |

Limits only stop adding things. People can always read, change and delete what they have, even over a limit.

## Environment variables

| Variable | Description |
| --- | --- |
| `NUXT_MANAGED` | `true` turns managed mode on. |
| `NUXT_WORKSPACE_ID` | This workspace's ID. Must match `workspaceId` in every signed document, and prefixes every new file. |
| `NUXT_ENTITLEMENTS` | The plan: a compact JWS signed by the control plane (see below). |
| `NUXT_ENTITLEMENTS_PUBLIC_KEY` | The control plane's Ed25519 public key: the raw 32 bytes in base64url, or a PEM `PUBLIC KEY` block. Separate several keys with commas to rotate. |
| `NUXT_MANAGED_NAME` | Your service's name, shown as "Managed by *name*" and on the sign-in button. Default: `your hosting provider`. |
| `NUXT_MANAGED_CONSOLE_URL` | Where admins manage the plan, export or delete the workspace, such as `https://console.example.com/workspaces/ws_01jf3k9q`. |
| `NUXT_MANAGED_OIDC_ISSUER` | Issuer of your OpenID Connect provider, for "Sign in with *your service*". Optional. |
| `NUXT_MANAGED_OIDC_CLIENT_ID` | This workspace's client ID at that provider. |
| `NUXT_MANAGED_OIDC_CLIENT_SECRET` | Its client secret. |
| `NUXT_MANAGED_OIDC_NAME` | The sign-in button's name. Default: `NUXT_MANAGED_NAME`. |

Also set the usual variables for each workspace, such as `NUXT_APP_SECRET`, `NUXT_SITE_URL` and `NUXT_MAIL_FROM`; see
[Environment variables](/reference/environment-variables). Register `https://<workspace address>/auth/oidc/callback` as
the redirect URI of each workspace's client.

## The plan document

`NUXT_ENTITLEMENTS` is a compact JWS (`header.payload.signature`, each part base64url) signed with Ed25519.

The header must be:

```json
{ "alg": "EdDSA", "typ": "ticketer-entitlements+jws" }
```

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

| Field | Description |
| --- | --- |
| `workspaceId` | Must equal `NUXT_WORKSPACE_ID`. |
| `plan.id`, `plan.name` | Your plan's ID and the name people see, up to 64 characters each. |
| `limits.seats` | Admins and members together. Suspended people and apps' bot accounts don't count. |
| `limits.viewers` | Viewers. |
| `limits.monitors` | Uptime monitors, enabled or paused. |
| `limits.monitorMinIntervalSec` | The shortest check interval, in seconds. Existing monitors with a shorter interval run at this one. |
| `limits.aiCreditsPerMonth` | AI per calendar month (UTC). One credit is 1,000 tokens, input plus output. |
| `limits.storageBytes` | Bytes of attachments stored. |
| `limits.alertChannels` | Monitoring alert channels. |
| `limits.automations` | Automations. |
| `features` | Flags, absent meaning off. Ticketer reads `byoAiKey`: the workspace may use its own AI provider and keys, and calls made with its own API key don't use credits. Other flags, such as `customDomain`, are shown in **Settings** > **Plan** for your own use. |
| `iat`, `exp` | Issued and expiry times, in seconds since the epoch. |

A missing or `null` limit means no limit. Unknown fields are ignored, so you can add fields before Ticketer reads
them.

### Renewing and changing the plan

Ticketer reads the document from the environment. To change the plan or renew it before `exp`, update
`NUXT_ENTITLEMENTS` on the workspace (a new Worker version, or a restart on Node). The workspace checks the document
again at least once a minute.

### When the document can't be used

| Situation | What happens |
| --- | --- |
| Valid | The plan applies. |
| Past `exp`, by up to 7 days | The plan still applies; admins see **Your plan needs renewing** in Settings. |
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

   | Field | Description |
   | --- | --- |
   | `workspaceId` | Must equal `NUXT_WORKSPACE_ID`. |
   | `jti` | 16 to 128 characters, unique per token. Each token works once. |
   | `email` | The owner's email. |
   | `username` | Optional: 3 to 30 letters, digits or `_`. A free username is derived from it (or from the email) when the account is created. |
   | `displayName` | Optional: the name shown, up to 200 characters. |
   | `iat`, `exp` | Seconds since the epoch. `exp` must be in the future and at most 15 minutes after `iat`. |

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

The owner can set a password with **Forgot password**, or use "Sign in with *your service*". The call is recorded in
**Settings** > **Audit log** as **Hosting service set the workspace owner**.

| Status | `data.code` | Meaning |
| --- | --- | --- |
| 200 | | Done. |
| 400 | | The body isn't `{ "token": "…" }`. |
| 401 | `invalid_token` | Bad signature, wrong `typ`, another workspace, expired, or too long-lived. The message says which. |
| 404 | | The workspace isn't in managed mode. |
| 409 | `token_used` | This `jti` was used before. Sign a new token. |
| 409 | `suspended` | The account with this email is suspended in the workspace. |
| 409 | `not_a_person` | The email belongs to an app's bot account. |
| 429 | | Too many refused tokens from this address. Wait a few minutes. |

## Limits people meet

When adding something would go past a limit, Ticketer answers `402` with a message such as "The Team plan includes 10
seats (admins and members). An admin can change the plan in Settings → Plan." and this `data`:

```json
{ "code": "plan_limit", "limit": "seats", "plan": "Team", "max": 10, "current": 10 }
```

| `limit` | Checked when |
| --- | --- |
| `seats` | Inviting an admin or member (unanswered invitations count), resending an expired invitation, accepting one, signing up or signing in with single sign-on as one, changing someone's role to admin or member, reactivating a suspended admin or member |
| `viewers` | The same, for viewers |
| `monitors` | Adding a monitor |
| `monitorMinIntervalSec` | Adding a monitor, or changing a monitor's interval |
| `aiCredits` | Any AI call: summaries, writing help, triage |
| `storageBytes` | Uploading attachments |
| `alertChannels` | Adding an alert channel |
| `automations` | Adding an automation |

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

- [Environment variables](/reference/environment-variables)
- [Deploy to Cloudflare](/guide/deploy-cloudflare)
- [Set up single sign-on](/admin/single-sign-on)
