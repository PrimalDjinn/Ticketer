# Push relay

The push relay delivers pushes to the Tenzi app on phones. Firebase Cloud Messaging (FCM, Android) and the Apple Push
Notification service (APNs, iOS) only accept messages signed with the app publisher's credentials, and a self-hosted
Tenzi server can't hold those. So each server sends its pushes here, signed with a **relay key**, and the relay
delivers them with the publisher's credentials.

The relay stores nothing: no device tokens, no message content. Its logs hold counts and error codes per key.

It accepts two kinds of relay key:

- **Keys the Tenzi control plane issues**, `rkw_…` for hosted workspaces and `rks_…` for self-hosted servers. The
  relay derives each key's secret from its id with `RELAY_KEY_SECRET`, so it needs no list of them. It refuses the
  ones on the control plane's denylist and reports how many pushes each one sent (see
  [Keys from the control plane](#keys-from-the-control-plane)).
- **Keys you list** in `RELAY_KEYS`, for servers you give a key by hand.

It's a [Nitro](https://nitro.build) server: the same routes build into a Cloudflare Worker (`cloudflare-module`
preset) or a Node server (`node-server` preset).

| Path                    | What                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `src/`                  | The relay itself (checking keys, the control plane, delivery), with no framework or runtime |
| `server/routes/`        | The routes: `GET /` and `/healthz`, `POST /v1/send`, and `404` or `405` for anything else   |
| `server/utils/relay.ts` | The relay for a request: settings from the Worker's environment or the process's            |
| `server/node/plugin.ts` | Node only: APNs over HTTP/2, and usage reports on a timer and when the server stops         |
| `nitro.config.ts`       | The Nitro configuration                                                                     |
| `wrangler.jsonc`        | The Worker's name, variables and rate limiting, merged into the Cloudflare build            |

## What a server sends

```http
POST /v1/send
x-relay-key: rk_acme
x-relay-timestamp: 1796904000
x-relay-signature: <base64url HMAC-SHA256 of "<timestamp>.<body>" with the key's secret>
content-type: application/json

{ "messages": [{ "provider": "fcm", "token": "…", "title": "Acme Support", "body": "Jane replied on #12", "link": "/tickets/12", "server": "https://tickets.example.com" }] }
```

The answer has a result for each token: `sent`, `invalid` (the server forgets that phone) or `failed` (with
`retryable` when worth trying again). The protocol is in `packages/push/src/relay.ts`.

| Answer | Meaning                                                                                                               |
| ------ | --------------------------------------------------------------------------------------------------------------------- |
| `200`  | Results for every message                                                                                             |
| `400`  | Not 1 to 100 messages, or a field is missing or too long (title 200, body 500, link 2000 characters)                  |
| `401`  | Unknown key, wrong signature, a revoked key, or a timestamp more than 5 minutes from the relay's clock                |
| `413`  | Body over 256 KB                                                                                                      |
| `429`  | The key's per-minute limit is used up, or a self-hosted key's monthly allowance; `Retry-After` says when to try again |

## Settings

| Name                                | Kind     | What                                                                                                                           |
| ----------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `RELAY_KEY_SECRET`                  | Secret   | The control plane's `TENZI_RELAY_KEY_SECRET` (at least 32 characters). Lets the relay check the keys the control plane issues. |
| `CONTROL_PLANE_URL`                 | Variable | The control plane's address, such as `https://tenzi.example.com`, for its denylist and usage reports.                          |
| `RELAY_KEYS`                        | Secret   | The keys servers may use, `<id>.<secret>`, separated by commas or new lines. Secrets are at least 32 characters.               |
| `FCM_SERVICE_ACCOUNT`               | Secret   | The Firebase project's service account, the whole JSON file on one line.                                                       |
| `APNS_KEY_ID`                       | Secret   | The APNs key's ID (10 characters).                                                                                             |
| `APNS_TEAM_ID`                      | Secret   | The Apple developer team ID (10 characters).                                                                                   |
| `APNS_PRIVATE_KEY`                  | Secret   | The `.p8` file's contents.                                                                                                     |
| `APNS_TOPIC`                        | Variable | The app's bundle ID. Default `llc.chiba.tenzi`.                                                                                |
| `APNS_ENVIRONMENT`                  | Variable | `production` (default), or `sandbox` for development builds of the iOS app.                                                    |
| `RATE_LIMIT_PER_MINUTE`             | Variable | Pushes each key in `RELAY_KEYS` may send per minute, per Worker instance or Node process. Default 600.                         |
| `RATE_LIMIT_WORKSPACE_PER_MINUTE`   | Variable | The same for hosted workspaces' keys (`rkw_`). Default: `RATE_LIMIT_PER_MINUTE`.                                               |
| `RATE_LIMIT_SELF_HOSTED_PER_MINUTE` | Variable | The same for self-hosted servers' keys (`rks_`). Default 60.                                                                   |
| `RATE_LIMITER`                      | Binding  | Cloudflare's rate limiting: 120 requests per key per minute across every location (`wrangler.jsonc`).                          |

Without FCM or APNs settings, the relay answers `failed` with `fcm_not_configured` or `apns_not_configured` for those
messages.

## Keys from the control plane

The Tenzi control plane gives every hosted workspace a key, and lets people who run Tenzi on their own server ask
for a free one on its **Push relay keys** page (`/relay`). A key is `<id>.<secret>`:

| Part     | Form                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------ |
| `id`     | `rkw_` (a hosted workspace) or `rks_` (a self-hosted server) + 20 characters `a-z2-7`            |
| `secret` | `base64url(HMAC-SHA256(RELAY_KEY_SECRET, "tenzi-relay-key:v1:<id>"))`, 43 characters, no padding |

Set `RELAY_KEY_SECRET` to the control plane's `TENZI_RELAY_KEY_SECRET` and `CONTROL_PLANE_URL` to its address. Then:

- **Checking keys.** For a request whose `x-relay-key` is such an id, the relay derives the secret and checks the
  signature as for any key.
- **Revoked keys and used-up allowances.** The relay reads `GET <CONTROL_PLANE_URL>/api/relay/denylist` and keeps the
  list for a minute (in memory, and on Workers in the Cache API so a location's instances share it). A revoked key gets
  `401` with `"reason": "revoked"`. A self-hosted key over its monthly allowance gets `429` with
  `"error": "over_allowance"` and a `Retry-After` until the date the list gives, the 1st of the next month. If the
  control plane can't be reached, the relay keeps the last list it had, keeps delivering, and logs
  `could not fetch the denylist`.
- **Usage.** The relay counts the pushes it delivered for each `rkw_` and `rks_` key and sends the counts to
  `POST <CONTROL_PLANE_URL>/api/relay/usage` about once a minute: on Workers after answering a request, on Node on a
  timer and when the server stops. The answer is the fresh denylist, so a key that just used up its allowance is
  refused straight away. Counts that couldn't be sent are kept for the next report.

Both calls carry `Authorization: Bearer <service token>`, where the token is
`base64url(HMAC-SHA256(RELAY_KEY_SECRET, "tenzi-relay-service:v1"))`. A wrong `RELAY_KEY_SECRET` makes the control
plane answer `404`, and the relay logs it.

Without `RELAY_KEY_SECRET` the relay refuses `rkw_` and `rks_` keys (unless they're listed in `RELAY_KEYS`). Without
`CONTROL_PLANE_URL` it accepts them but can't refuse revoked keys or report usage: it logs
`CONTROL_PLANE_URL is not set` when it starts. `GET /healthz` shows both: `"derivedKeys"` and `"controlPlane"`.

> [!WARNING]
> Changing `RELAY_KEY_SECRET` changes every key the control plane issued. Change it on the control plane and the relay
> together, and only when you mean to replace every key.

## Make a relay key

To get a key for a self-hosted server from Tenzi, see
[Set up push notifications for the app](../docs/admin/push-notifications.md#set-up-delivery-on-your-own-server).

To give a server a key by hand, make one per server and give the server's admin the whole key:

```bash
echo "rk_$(openssl rand -hex 4).$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')"
```

Add it to `RELAY_KEYS`. The admin sets it as `NUXT_PUSH_RELAY_KEY`, with `NUXT_PUSH_RELAY_URL` set to the relay's
address. To revoke a key, remove it from `RELAY_KEYS`. Don't start the id with `rkw_` or `rks_`: those are the control
plane's.

## Get the credentials

### FCM

1. In the [Firebase console](https://console.firebase.google.com), create a project and add an Android app with the
   package name `llc.chiba.tenzi`.
2. Download its `google-services.json`: the Android build reads it from `TENZI_GOOGLE_SERVICES_JSON` (see
   `apps/native`). Don't commit it.
3. Under **Project settings** > **Service accounts**, select **Generate new private key**. The downloaded JSON is
   `FCM_SERVICE_ACCOUNT`.

### APNs

1. At [developer.apple.com](https://developer.apple.com/account/resources/authkeys/list), under **Keys**, create a key
   with **Apple Push Notifications service (APNs)** turned on.
2. Download the `.p8` file (you can only download it once). Its contents are `APNS_PRIVATE_KEY`, the key's ID is
   `APNS_KEY_ID`, and your team ID (top right of the page) is `APNS_TEAM_ID`.

## Deploy to Cloudflare

From this folder:

1. Sign in, and build the Worker:

   ```bash
   pnpm exec wrangler login
   pnpm build:cloudflare
   ```

   The build writes the Worker to `.output/server/`, with its Wrangler configuration in
   `.output/server/wrangler.json`: `wrangler.jsonc` here, plus the entry point. Pass
   `--config .output/server/wrangler.json` to every `wrangler` command here: otherwise Wrangler may pick up the web
   app's configuration in the repository root.

2. Set the secrets:

   ```bash
   pnpm exec wrangler secret put RELAY_KEY_SECRET --config .output/server/wrangler.json
   pnpm exec wrangler secret put RELAY_KEYS --config .output/server/wrangler.json
   pnpm exec wrangler secret put FCM_SERVICE_ACCOUNT --config .output/server/wrangler.json < service-account.json
   pnpm exec wrangler secret put APNS_KEY_ID --config .output/server/wrangler.json
   pnpm exec wrangler secret put APNS_TEAM_ID --config .output/server/wrangler.json
   pnpm exec wrangler secret put APNS_PRIVATE_KEY --config .output/server/wrangler.json < AuthKey_ABC123DEFG.p8
   ```

   Skip `RELAY_KEY_SECRET` if you don't use the Tenzi control plane, and `RELAY_KEYS` if you only use its keys.

3. Deploy, with the control plane's address:

   ```bash
   pnpm run deploy --var CONTROL_PLANE_URL:https://tenzi.example.com
   ```

   `pnpm run deploy` builds the Worker again and runs `wrangler deploy` with the generated configuration.
   `wrangler deploy` replaces the Worker's variables with those in `wrangler.jsonc`, so pass `--var` on every deploy,
   or keep `CONTROL_PLANE_URL` in the `vars` of your own copy of `wrangler.jsonc`. Wrangler prints the
   address, for example `https://tenzi-push-relay.example.workers.dev`. Add a custom domain in the dashboard if you
   like.

4. Check it: `curl https://tenzi-push-relay.example.workers.dev/healthz` shows `"fcm": true`, `"apns": true` and,
   with the control plane, `"derivedKeys": true` and `"controlPlane": true`.

> [!WARNING]
> APNs only speaks HTTP/2. The Workers runtime itself doesn't, so `wrangler dev` can't reach APNs at all. A deployed
> Worker reaches other sites through Cloudflare's network, which is reported to use HTTP/2 with APNs, but this relay
> hasn't been tried against Apple's servers yet. If iOS pushes fail with a network error, run the Node server below.

## Run on Node

Build the Node server, then start it:

```bash
pnpm install
cd apps/push-relay
pnpm build:node
PORT=8787 node --env-file=relay.env .output/server/index.mjs
```

`relay.env` holds the settings above (keep it out of the repository). `PORT` defaults to 3000 and `HOST` to every
address. `.output/` holds everything the server needs, so you can copy it to another machine with Node 22 or later and
start it there. The Node server talks HTTP/2 to APNs and keeps the control plane's denylist in memory. Put it behind a
reverse proxy with https.

## Develop

| Command                 | What                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm test`             | The tests, with FCM, APNs and the control plane mocked                                          |
| `pnpm typecheck`        | Types                                                                                           |
| `pnpm dev`              | The Nitro development server on `http://localhost:8787`, with settings from `.env`              |
| `pnpm dev:cloudflare`   | The Cloudflare build under `wrangler dev` on port 8787; add `--env-file .dev.vars` for settings |
| `pnpm build:node`       | The Node server in `.output/` (start it with `pnpm start`)                                      |
| `pnpm build:cloudflare` | The Worker in `.output/`, with `.output/server/wrangler.json`                                   |
| `pnpm run deploy`       | The Cloudflare build, deployed with `wrangler deploy`                                           |

Both builds write to `.output/`, so the second replaces the first. Point FCM and APNs at a mock with `FCM_OAUTH_URL`,
`FCM_API_URL` and `APNS_BASE_URL` in `.env` (`pnpm dev`) or `.dev.vars` (`pnpm dev:cloudflare --env-file .dev.vars`),
both ignored by git.

The relay is a Nitro server like every Tenzi server: add a route in `server/routes/`, not a hand-written Worker or
Node entry point. See [AGENTS.md](../../AGENTS.md#stack).
