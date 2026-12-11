# Environment variables

This page lists every environment variable Ticketer reads, grouped by purpose. "Applies to" says whether a variable
works on Node (including Docker), on Cloudflare, or both.

On Cloudflare, set runtime variables as Worker secrets (`wrangler secret put <NAME>`) or variables. On Docker, export
them before `docker compose up`; see [Run with Docker](/guide/docker). Where a value can also be set in **Settings**,
the environment variable wins and the field is locked there.

## Required

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_APP_SECRET` | None. Development generates one. | Seals sign-in cookies and derives the key that encrypts secrets saved in Settings. At least 32 characters; generate with `openssl rand -base64 32`. | Both |

::: warning
Changing `NUXT_APP_SECRET` signs everyone out and makes saved secrets unreadable: the SMTP password, the single sign-on
client secret and integration signing secrets. Re-enter them and rotate integration credentials after a change.
Ticketer replaces its Web Push key by itself, and each browser subscribes again the next time its person opens
Ticketer; see
[Push notifications stopped working for everyone](/reference/troubleshooting#push-notifications-stopped-working-for-everyone).
:::

## First admin

See [Create the first admin](/admin/first-admin).

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_ADMIN_EMAIL` | None | Email of an admin created on the first request, if no account uses it. | Both |
| `NUXT_ADMIN_PASSWORD` | None | That admin's password. At least 8 characters. | Both |
| `NUXT_ADMIN_NAME` | `admin` | That admin's username: 3 to 30 letters, numbers or underscores. | Both |

## Email

See [Set up email](/admin/email).

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_MAIL_FROM` | None | Sender address, such as `Ticketer <support@example.com>`. Overrides **From address** in Settings. | Both |
| `NUXT_MAIL_SMTP_URL` | None | SMTP connection URL, such as `smtps://user:password@smtp.example.com:465`. Overrides the **SMTP server** settings. | Node |

On Cloudflare, mail uses the `EMAIL` binding instead of SMTP; see [Cloudflare build](#cloudflare-build).

## Single sign-on

Each variable pins one field in **Settings** > **Sign-in**. See [Set up single sign-on](/admin/single-sign-on).

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_OIDC_ENABLED` | `true` when `NUXT_OIDC_ISSUER` and `NUXT_OIDC_CLIENT_ID` are set; otherwise the Settings switch | Turns single sign-on on or off. Accepts `true`, `false`, `1`, `0`, `yes`, `no`, `on`, `off`. | Both |
| `NUXT_OIDC_ISSUER` | None | Issuer URL. Must be `https://`, except for `localhost`. | Both |
| `NUXT_OIDC_CLIENT_ID` | None | Client ID. | Both |
| `NUXT_OIDC_CLIENT_SECRET` | None | Client secret. Leave empty for a public client. | Both |
| `NUXT_OIDC_NAME` | `Single sign-on` | Button label: "Continue with …". | Both |
| `NUXT_OIDC_SCOPES` | `openid email profile` | Scopes, separated by spaces or commas. `openid` is always added. | Both |
| `NUXT_OIDC_DEFAULT_ROLE` | `external` | Role for new people: `external`, `viewer`, `member`, or `none` (only invited or group-mapped people). | Both |
| `NUXT_OIDC_GROUPS_CLAIM` | `groups` | Claim that lists groups. Dotted paths work, such as `realm_access.roles`. | Both |
| `NUXT_OIDC_ROLE_GROUPS` | None | Group-to-role mapping: `role:group` pairs separated by commas, such as `admin:ticketer-admins,member:staff`. | Both |
| `NUXT_OIDC_ONLY` | `false` | `true` hides password sign-in (except for admins), sign-up and reset. | Both |
| `NUXT_OIDC_ALLOW_PASSWORD` | `false` | Escape hatch: `true` keeps password sign-in, sign-up and reset working whatever `NUXT_OIDC_ONLY` or **Single sign-on only** says. Remove it once single sign-on works again. | Both |
| `NUXT_OIDC_REDIRECT_URL` | `<origin>/auth/oidc/callback`, with `NUXT_APP_BASE_URL` before `auth/` when set | Full callback URL. Set it only when a proxy hides the public address. | Both |

## Appearance

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_PUBLIC_APP_NAME` | The **Name** in Settings → Branding, else `Ticketer` | Name shown in the app, on the public pages, in page titles, push notifications and emails. Overrides **Name** in Settings. See [Brand your site](/admin/branding). | Both |

## Site address

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_SITE_URL` | The address of the request; for scheduled emails, the address the team last opened Ticketer at | Public origin, such as `https://tickets.example.com`. Every link Ticketer sends out starts with it: emails (invitations, password resets, notifications, reminders), the logo in emails, links given to other apps, GitHub issues and the GitHub App's addresses. Give the origin only. A path is accepted only if it equals `NUXT_APP_BASE_URL`; any other path is ignored, with a warning in the log. | Both |
| `NUXT_APP_BASE_URL` | `/` | The path Ticketer is served at, such as `/support/`, when it shares a host with other sites. Every page, API route, file and the realtime connection then live under it, and `/` itself is not served. Set when the server starts; no rebuild needed. See [Serve Ticketer under a path](/guide/docker#serve-ticketer-under-a-path). | Both |

Links in emails are `NUXT_SITE_URL` (or the request's origin), then `NUXT_APP_BASE_URL`, then the page: with
`NUXT_SITE_URL=https://example.com` and `NUXT_APP_BASE_URL=/support/`, a password reset link starts with
`https://example.com/support/auth/reset/`. Discovery documents that clients fetch from Ticketer itself, such as
`/.well-known/oauth-authorization-server`, and the single sign-on callback use the address of the request, so they
always match the host the person or client is on.

### Under a path

With `NUXT_APP_BASE_URL` set to a path such as `/support/`:

- The sign-in cookie is named after the path (`nuxt-auth-session-support`) and limited to it (`Path=/support`), like
  Ticketer's other cookies, so sites under other paths of the same host never see or replace it. Set
  `NUXT_SESSION_NAME` or `NUXT_SESSION_COOKIE_PATH` to choose other values.
- Changing the path, or adding one to an existing site, signs everyone out once, because the cookie's name changes.
- The light or dark mode choice is kept in the browser's local storage, which every path on the host shares.

## Security

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_CONTENT_SECURITY_POLICY` | Enforced | Every page carries a Content-Security-Policy: scripts only from this host (and the bot-protection provider), no plugins, and no framing by other sites. `report-only` only reports violations in the browser's console; `off` sends no policy. Use them if something you add in front of Ticketer, such as an analytics script injected by a proxy, stops working. | Both |

## Bot protection

See [Protect forms from bots](/admin/bot-protection). Each variable overrides its field in Settings.

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_CAPTCHA_PROVIDER` | Settings, else off | `turnstile`, `recaptcha` (v2 checkbox) or `none`. | Both |
| `NUXT_CAPTCHA_SITE_KEY` | None | The provider's site key. Public. | Both |
| `NUXT_CAPTCHA_SECRET_KEY` | None | The provider's secret key. On Cloudflare, add it as a secret. | Both |

## AI

See [Set up AI](/admin/ai). AI is turned on, and everything else is chosen, in **Settings** > **AI**. These variables
only hold secrets, each overriding the one stored in Settings, so you can keep keys out of the database.

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_AI_API_KEY` | None | Key for the OpenAI- or Anthropic-compatible provider. | Both |
| `NUXT_AI_CLOUDFLARE_ACCOUNT_ID` | None | For Workers AI and Clef from Node, without the `AI` binding. | Node |
| `NUXT_AI_CLOUDFLARE_API_TOKEN` | None | A Cloudflare API token with the **Workers AI** permission, for the same. | Node |
| `NUXT_AI_OPENROUTER_API_KEY` | None | OpenRouter key, for the Jev classifier. | Both |

## GitHub

See [Sync projects with GitHub issues](/admin/github). Each variable overrides the GitHub App stored in Settings.

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_GITHUB_APP_ID` | Settings | The GitHub App's ID. | Both |
| `NUXT_GITHUB_APP_SLUG` | Settings | The app's URL name, from `github.com/apps/<slug>`. | Both |
| `NUXT_GITHUB_PRIVATE_KEY` | Settings | The app's private key (PEM). `\n` sequences are turned into line breaks. | Both |
| `NUXT_GITHUB_WEBHOOK_SECRET` | Settings | The app's webhook secret. | Both |
| `NUXT_GITHUB_API_URL` | `https://api.github.com` | API address, for GitHub Enterprise Server. | Both |
| `NUXT_GITHUB_WEB_URL` | `https://github.com` | Web address, for GitHub Enterprise Server. | Both |

## API and webhooks

See [Use the API](/integrate/api) and [Send events to other tools](/admin/webhooks).

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_API_RATE_LIMIT` | `600` | Requests per minute per access token. Counted per server process, or per Worker instance on Cloudflare, so it's a guard rather than an exact quota. | Both |
| `NUXT_WEBHOOKS_ALLOW_PRIVATE_NETWORK` | `false` | `true` lets webhooks reach private and local addresses (`10.x`, `192.168.x`, `localhost`…) and plain `http://`, for receivers such as n8n on the same network. The same goes for alert channels and the monitoring heartbeat. It lets admins make the server call internal hosts, so turn it on only when you need it. On Cloudflare, Workers can only reach public addresses anyway. | Both |

## Push notifications

Pushes to the Android and iOS app. See [Set up push notifications for the app](/admin/push-notifications). Browsers
and UnifiedPush need none of these.

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_PUSH_RELAY_URL` | — | The push relay's address, such as `https://push.example.com`. Android (FCM) and iOS (APNs) pushes go through it. | Both |
| `NUXT_PUSH_RELAY_KEY` | — | This server's relay key, `<id>.<secret>`, from whoever runs the relay: on your own server, a free `rks_…` key from Tenzi's **Push relay keys** page, when the Tenzi service is available. It signs every request; only the id is sent. | Both |
| `NUXT_FCM_SERVICE_ACCOUNT` | — | A Firebase service account (the JSON file, on one line), to send Android pushes straight to FCM. Only for an Android app you build with that Firebase project. Wins over the relay for Android. | Both |

The push relay itself (`apps/push-relay`) has its own settings, such as `RELAY_KEY_SECRET`, `CONTROL_PLANE_URL` and
its per-minute limits; they're listed in its `README.md`.

## Paging

Personal pages through Telegram. See [Set up paging](/admin/paging). Admins can also store the bot token under
**Monitoring** > **Paging** instead.

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_TELEGRAM_BOT_TOKEN` | — | The paging bot's token from @BotFather. Wins over the token stored under **Monitoring** > **Paging**; an admin still selects **Connect** there to register the webhook. | Both |
| `NUXT_TELEGRAM_API_URL` | `https://api.telegram.org` | Another Bot API server, such as a self-hosted `telegram-bot-api`, or a stand-in for tests. | Both |

## Node server

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `LIBSQL_URL` | `file:.data/db/sqlite.db`, relative to the working directory (`apps/web/` for `pnpm dev` and `pnpm start`; Docker image: `file:/app/.data/db/sqlite.db`) | SQLite database. The directory is created if needed. | Node |
| `PORT` | `3000` | Port to listen on. | Node |
| `HOST` | All interfaces (the Docker image sets `0.0.0.0`) | Interface to listen on. | Node |
| `NUXT_TRUST_PROXY` | Unset: the connecting address. **Required in the Docker image.** | Where the visitor's network address comes from, for [sign-in limits](/admin/bot-protection#limits-on-sign-in-and-account-forms) and logs. `none`: the connecting address (nothing in front). `cloudflare`: the `CF-Connecting-IP` header, behind Cloudflare Tunnel or proxied DNS. `1` (or `true`), `2`…: the number of proxies that add to `X-Forwarded-For`; the address is that many entries from the right. Set it only when the proxy is the only way in. On Cloudflare Workers, `CF-Connecting-IP` is always used. See [Run behind a reverse proxy](/guide/docker#run-behind-a-reverse-proxy). | Node |

If `LIBSQL_URL` is unset, a `DATABASE_URL` with a `file:`, `libsql:`, `http(s):` or `ws(s):` URL is used instead. A
`DATABASE_URL` with any other scheme, such as `postgres://`, is ignored with a warning.

## Docker Compose

Read by `docker-compose.prod.yml` (and, for `TICKETER_PORT`, `docker-compose.yml`), not by the app.

| Variable | Default | Description |
| --- | --- | --- |
| `TICKETER_IMAGE` | `ghcr.io/chiballc/ticketer:latest` | Image to run, such as a `:sha-<commit>` tag or a fork's image. |
| `TICKETER_BIND` | `127.0.0.1` | Host interface the port is published on. |
| `TICKETER_PORT` | `3000` | Host port. |
| `CLOUDFLARE_TUNNEL_TOKEN` | None | Tunnel token. Required with `--profile tunnel`. |

## Cloudflare build

Read by `pnpm build:cloudflare` (and by `pnpm build` in Cloudflare Workers Builds) when it writes
`apps/web/.output/server/wrangler.json`. Set them in the shell or CI that runs the build, not on the Worker.

| Variable | Default | Description |
| --- | --- | --- |
| `CF_WORKER_NAME` | `ticketer` | Worker name. |
| `CF_D1_DATABASE_ID` | None: the first deploy creates a database | ID of an existing D1 database. |
| `CF_D1_DATABASE_NAME` | `ticketer` | D1 database name. |
| `CF_R2_BUCKET` | None: the first deploy creates a bucket | Name of an existing R2 bucket. |
| `CF_CUSTOM_DOMAIN` | None | Hostname to serve the Worker on. Its zone must be on the same account. |
| `CF_SEND_EMAIL` | None | `true` adds the `EMAIL` send_email binding for Cloudflare Email Sending. |
| `NITRO_PRESET` | `node-server`, or `cloudflare-durable` in Workers Builds | Build target. The `build:node` and `build:cloudflare` scripts set it. |
| `NUXT_TARGET` | Unset | `native` builds the pages client-only for the desktop and mobile apps (`pnpm native:frontend`). See [Build the apps](/guide/build-apps). |

## GitHub Actions

The deploy job in `.github/workflows/ci.yml` reads repository secrets and variables. See
[Deploy from GitHub Actions](/guide/deploy-cloudflare#deploy-from-github-actions).

| Name | Kind | Description |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | Secret | API token with Workers, D1 and R2 edit permissions. |
| `CLOUDFLARE_ACCOUNT_ID` | Variable | Cloudflare account ID. |
| `CF_D1_DATABASE_ID` | Variable | D1 database ID. Required for the deploy job. |
| `NUXT_APP_SECRET` | Secret | Uploaded as a Worker secret. |
| `NUXT_ADMIN_PASSWORD` | Secret | Optional. Uploaded as a Worker secret. |
| `NUXT_ADMIN_EMAIL`, `NUXT_MAIL_FROM` | Variable | Optional. Set as Worker variables. |
| `CF_R2_BUCKET`, `CF_WORKER_NAME`, `CF_CUSTOM_DOMAIN`, `CF_SEND_EMAIL` | Variable | Optional. Passed to the build. |

## Managed mode

Only for operators of a hosted service that runs one workspace per team; self-hosted instances leave these unset. See
[Run Ticketer as a hosted service](/guide/managed-mode).

| Variable | Default | Description | Applies to |
| --- | --- | --- | --- |
| `NUXT_MANAGED` | None | `true` turns managed mode on: plan limits, the owner created by the control plane, and email, AI and sign-in provided by the service. | Both |
| `NUXT_WORKSPACE_ID` | None | The workspace's ID, 1 to 64 letters, digits, `-` or `_`. Required in managed mode; prefixes every new file. | Both |
| `NUXT_ENTITLEMENTS` | None | The plan: a JWS signed by the control plane. | Both |
| `NUXT_ENTITLEMENTS_PUBLIC_KEY` | None | The control plane's Ed25519 public key (base64url raw key or PEM), several separated by commas. | Both |
| `NUXT_MANAGED_NAME` | `your hosting provider` | The service's name, shown as "Managed by …". | Both |
| `NUXT_MANAGED_CONSOLE_URL` | None | Where admins manage the plan, export or delete the workspace. | Both |
| `NUXT_MANAGED_OIDC_ISSUER` | None | Issuer for "Sign in with *the service*". Takes the place of `NUXT_OIDC_ISSUER`. | Both |
| `NUXT_MANAGED_OIDC_CLIENT_ID` | None | The workspace's client ID there. | Both |
| `NUXT_MANAGED_OIDC_CLIENT_SECRET` | None | Its client secret. | Both |
| `NUXT_MANAGED_OIDC_NAME` | `NUXT_MANAGED_NAME` | The sign-in button's name. | Both |

## What's next

- [Deploy to Cloudflare](/guide/deploy-cloudflare)
- [Run with Docker](/guide/docker)
- [Troubleshooting](/reference/troubleshooting)
- [Run Ticketer as a hosted service](/guide/managed-mode)
