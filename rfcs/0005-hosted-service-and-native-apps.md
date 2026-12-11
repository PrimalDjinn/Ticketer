# RFC 0005: A hosted service, a monorepo and native apps

|        |                                                                                                                                                           |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status | Draft                                                                                                                                                     |
| Date   | 2026-12-10                                                                                                                                                |
| Scope  | What changes in the open-source app so it can run as a hosted service as well as self-hosted, ship as desktop and mobile apps, and grow in one repository |

## Summary

The hosted product is named **Tenzi**. Until `tenzi.app` is bought it lives under `tenzi-app.chiba.llc`, and the apps use
the identifier `llc.chiba.tenzi`. The open-source project keeps the `ticketer` codename in code until one rename pass
before the first app release.

Ticketer stays open source (Apache-2.0) and self-hostable. It will also be sold as a hosted service, with apps for
Windows, macOS, Linux, Android and iOS: direct downloads first, the stores once the accounts are paid for.

- **One workspace per team.** The hosted service gives each team its own isolated Ticketer: its own Worker, database,
  file storage and Durable Objects, created by a private control plane through Cloudflare Workers for Platforms. The
  app keeps its single-tenant design, so hosted and self-hosted teams run the same code.
- **A monorepo.** The repository becomes a pnpm + Turborepo workspace: the app, the native shell, the docs and shared
  packages, with one lint, test and release setup.
- **Native apps.** A Tauri 2 shell wraps a client-only build of the app. It connects to any Ticketer, hosted or
  self-hosted, signs in with the OAuth server Ticketer already has, and receives push notifications through a relay.
- **Managed mode.** When the control plane runs a workspace, some settings (email, AI keys, sign-up, limits) come from
  the platform instead of the admin. Self-hosted instances are unaffected.

The control plane itself (sign-up, billing, provisioning, the marketing site and the operator console) is private and
is described in its own repository. This RFC covers only what the public app needs.

## Goals

- Hosted and self-hosted teams get the same features from the same code. Nothing in this repository depends on the
  private control plane.
- A team's data never shares a database with another team's.
- The desktop and mobile apps work with any Ticketer server, not only the hosted one.
- One command each to lint, typecheck, test and build everything, locally and in CI.

## Non-goals

- Billing, pricing, plans, the marketing site and the operator console: private repository (`ChibaLLC/tenzi-cloud`).
- A different database. Ticketer stays on SQLite (see [Database](#database)).
- Calls. Cloudflare Realtime fits well, but it gets its own RFC once the apps exist.
- Paging and two-way chat channels: [RFC 0004](0004-urgent-paging.md).

## Repository and organisation

The repository moved to [`ChibaLLC/Ticketer`](https://github.com/ChibaLLC/Ticketer) on 10 December 2026. GitHub
redirects the old URL, but these still need updating by hand:

- the Git remotes on every machine;
- the GitHub App installation used for issue sync, if it was installed on the personal account;
- repository secrets and variables (Cloudflare, signing keys), which don't move with a transfer;
- the container image name: `ghcr.io/<owner>/ticketer` follows the owner, so self-hosters' compose files change;
- links in the docs and the README.

### Layout

```text
apps/
  web/          The Nuxt app: pages, API, realtime, migrations (today's repository root)
  native/       Tauri 2 shell for desktop, Android and iOS; builds apps/web as a client-only bundle
  docs/         The VitePress docs (today's docs/)
packages/
  schemas/      Zod schemas shared by the server, the web client and the native shell
  tsconfig/     Shared TypeScript base config for scripts and packages
  tauri-plugins/  Our own Tauri plugins, when the official ones aren't enough (none at first)
tooling/
  structure/    Naming rules for files and folders (borrowed from hello-finueva's structure lint)
rfcs/
skills/
```

- **Why `apps/web` stays one app.** The pages, the API and the realtime Durable Object share types, utilities and
  the database schema. Splitting the server out would add a package boundary through every feature for no gain. The
  native shell reuses the app by building it with `ssr: false`, instead of copying the pages.
- **Shared schemas move gradually.** Request schemas live next to their handlers today. A schema moves to
  `packages/schemas` when a second place needs it, starting with the ones the native shell calls.
- **Root scripts.** `pnpm dev`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm docs:build` run
  through Turborepo, with caching for lint, typecheck, test and build.

The move happens after the open pull requests are merged, in one pull request that only moves files and fixes paths,
so it's easy to review and to rebase against.

### Quality tooling

| Tool                               | Use                                                                                                                                                                                                                                            |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **oxlint**                         | Linting, in place of ESLint: fast enough to run on every save and in the pre-commit hook. Rules: correctness, suspicious, the Vue and TypeScript plugins, and a few of our own conventions (no `v-html`, no Node-only imports in server code). |
| **Prettier**                       | Formatting, with the current style (no semicolons, single quotes, 120 columns). We switch to oxfmt once it formats Vue files.                                                                                                                  |
| **Structure lint**                 | Flags sibling files that should be a folder (`ticket-labels.ts`, `ticket-links.ts`, `ticket-duplicates.ts` → `ticket/`). Starts with a baseline of today's files so it only checks new and moved ones.                                         |
| **Vitest**                         | Unit tests and Nuxt runtime tests (`@nuxt/test-utils`), replacing `node --test`. Server tests run against both libsql and D1 (Miniflare).                                                                                                      |
| **Playwright**                     | End-to-end tests of the main journeys: report a problem, reply, hand off to a project, chat, sign in with SSO. Runs against the Node build in CI.                                                                                              |
| **simple-git-hooks + lint-staged** | Pre-commit: format and lint the staged files. Commit-msg: conventional commits, which the changelog relies on.                                                                                                                                 |
| **syncpack**                       | Keeps dependency versions the same across workspace packages.                                                                                                                                                                                  |
| **knip**                           | Finds unused files, exports and dependencies, in CI on a weekly schedule.                                                                                                                                                                      |

Validation keeps zod everywhere and borrows three habits from hello-finueva:

- `.strict()` request objects, so unknown fields are refused instead of ignored;
- error messages written for people, with a stable code in `data.code` (`ticket_not_found`) for programs;
- bounded body readers (a size limit and a timeout) for webhooks and uploads.

## Hosted workspaces

### Isolation

The control plane creates a workspace with the Cloudflare API:

1. A **D1 database**, with the app's migrations applied.
2. A **user Worker** in a Workers for Platforms dispatch namespace: the same bundle self-hosters deploy, with the
   workspace's D1, the shared R2 bucket, its Durable Object namespace and its settings bound to it.
3. An **address**: `tenzi-app.chiba.llc/acme` for now. The dispatch Worker reads the first path segment and passes the
   request to that workspace's Worker. A team's own domain (through Cloudflare for SaaS custom hostnames) and
   subdomains (`acme.tenzi-app.chiba.llc`) can come later; both serve the workspace at the root instead.

Every request reaches the workspace's own Worker, which only has its own database bound. A bug in a query can't read
another team's rows, because they aren't in that database.

### Workspaces under a path

Serving every workspace from one host means they share one browser origin. The app must therefore work under a base
path, and keep workspaces apart in the browser:

| Area                  | Requirement                                                                                                                                                                                                                                                                                    |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routing               | Nuxt `app.baseURL` set per workspace at runtime (`NUXT_APP_BASE_URL=/acme/`); every link, API call, asset, WebSocket and redirect uses it. Self-hosters keep `/`.                                                                                                                              |
| Cookies               | Scoped to the workspace's path (`Path=/acme/`), and named per workspace, so signing in to one workspace never replaces another's session.                                                                                                                                                      |
| Links leaving the app | Emails, notifications, OAuth and OIDC redirect URIs, webhooks, the chat widget's script, public help and issue pages, and `/.well-known` files all include the path.                                                                                                                           |
| Browser storage       | Local storage, the service worker's scope and push subscriptions are per workspace path.                                                                                                                                                                                                       |
| Safety                | One origin means a script running in one workspace could read another's pages in the same browser. User text is already rendered without HTML; on top of that, a strict Content Security Policy, and no customer-supplied HTML or scripts anywhere (custom branding stays images and colours). |
| Moving later          | When a workspace gets a domain or subdomain, the old path redirects permanently.                                                                                                                                                                                                               |

### Custom domains

A team can serve its workspace from its own domain, such as `support.acme.com`, through Cloudflare for SaaS custom
hostnames:

1. An admin enters the domain in the workspace's settings.
2. The control plane creates the custom hostname and shows two DNS records: a `CNAME` to
   `customers.tenzi-app.chiba.llc` and a `TXT` record that proves ownership and lets Cloudflare issue the certificate.
3. The settings page shows the status (**Waiting for DNS**, **Issuing certificate**, **Active**) until it's live.
4. The dispatch Worker maps the hostname to the workspace and serves it at `/`. The path address redirects there
   permanently.

| Area              | Requirement                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Canonical address | The workspace stores its public address; every generated link uses it (emails, OAuth and OIDC redirect URIs, webhooks, the chat widget, public pages). |
| Sessions          | Cookies belong to a host, so people sign in again once on the new domain; native apps follow the redirect and update the saved server.                 |
| Takeover          | The hostname is removed with the workspace, and changes are rate-limited, so a CNAME left pointing at Tenzi can't be claimed by another team.          |
| Email             | Sending from the team's domain is a separate step (SPF and DKIM verification); until then mail comes from Tenzi's address.                             |

Self-hosted instances already run on their own domain and are unaffected.

The control plane's own pages stay at the root (`/`, `/signup`, `/login`, `/billing`), so workspace slugs can't use
those names.

**Files.** R2's bucket limit is too low for one bucket per workspace, so workspaces share a bucket and every path
starts with the workspace id. The prefix is added in the storage driver, not in feature code, so no feature can forget
it.

**Updates.** A release uploads the new bundle to each workspace in waves (internal workspaces, then 5%, then the
rest), applying D1 migrations before switching the Worker. A failed migration stops the rollout for that wave. This
means **every migration must work with the previous release's code** (add columns before using them, drop them a
release later). This rule applies to self-hosting too.

### Managed mode

The control plane sets `NUXT_MANAGED=true` and a signed **entitlements** document (plan, limits, features) on each
workspace. In managed mode:

| Area                    | Self-hosted                         | Managed                                                                                                             |
| ----------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Email                   | Admin sets SMTP or Cloudflare Email | Platform email, with the workspace's own sending domain as an option                                                |
| AI                      | Admin brings provider keys          | Included credits, plus bring-your-own key on higher plans                                                           |
| Sign-up and first admin | First account becomes admin         | The person who created the workspace is the admin; there is no "first account" step                                 |
| Sign-in                 | Passwords, OIDC                     | Also "Sign in with Tenzi" (central accounts, below)                                                                 |
| Limits                  | None                                | Seats, monitors, AI credits, storage and channels from the entitlements, enforced by the server with clear messages |
| Danger zone             | Delete everything                   | Export, transfer ownership and delete the workspace, handled by the control plane                                   |

Settings managed by the platform show as read-only with a short explanation, not hidden.

Entitlements are checked in one place (`server/utils/entitlements.ts`). Self-hosted instances have no limits, and no
feature is held back from them. Hosting is what's sold, not features.

### Central accounts

A person can belong to several workspaces. The control plane is an **OIDC provider**, and every managed workspace
trusts it as a sign-in option, using the OIDC sign-in Ticketer already has. Each workspace still has its own users
table (roles, follows, notifications). The central account is only the identity, linked through `user_identities`.

People outside the team (customers and guests) aren't central accounts. They belong to one workspace, as today.

## Native apps

### Shell

`apps/native` holds a Tauri 2 project:

- **Identifier:** `llc.chiba.tenzi`, from the `chiba.llc` domain. Store identifiers can't change after release; this one
  stays even if the product later moves to `tenzi.app`.
- **Frontend:** `apps/web` built with `ssr: false` (`nuxt generate`) into the shell, with a splash screen.
- **Desktop:** one window, tray icon, close-to-tray, single instance (a second launch focuses the first and passes on
  deep links), autostart off by default, and an in-app updater with signed updates.
- **Mobile:** edge-to-edge layout, the share sheet (share a screenshot into a new ticket), haptics and badges.

The build wrapper follows hello-finueva's `scripts/tauri.js`: one entry point for dev, device-over-USB dev and release
builds that sets up signing from the environment. One difference: per-build settings (updater key, deep-link domains)
go in a generated, untracked overlay passed with `tauri --config`, instead of rewriting the tracked `tauri.conf.json`.

### Connecting to a server

Unlike an app with one fixed backend, the native app works with any Ticketer:

1. On first launch: **Sign in to Tenzi** (hosted), or **Connect to a server** and type an address.
2. For a hosted account, the app lists the person's workspaces from the control plane; a self-hosted address is used
   directly after checking that it answers `/api/public/site`.
3. The app keeps a list of servers and accounts and can switch between them, like a mail app with several accounts.

The chosen origin is the API base for every request. The server allows the native origins (`tauri://localhost`,
`http://tauri.localhost`) in CORS for the API only.

### Signing in

Cookies in a WebView talking to another origin are unreliable, especially on iOS. The native app uses **bearer
tokens**, from the OAuth 2.1 server Ticketer already has (authorization code + PKCE, refresh tokens):

1. The app registers as a public client (no secret) with redirect `llc.chiba.tenzi://oauth` and, where the
   platform allows it, an `https` app link on the server.
2. Sign-in opens the system browser (not the WebView) at the server's `/oauth/authorize`, so passwords, SSO and
   passkeys work exactly as on the web.
3. The browser returns the code to the app via the deep link; the app exchanges it with the PKCE verifier.
4. Tokens are kept in the OS keychain (Keychain, Android Keystore, Windows Credential Manager, Secret Service), never
   in local storage.
5. Realtime connects with the access token. Refresh happens before expiry and on a 401.

The app gets a token scope that matches a person's session (not an app's limited scopes). Signing out revokes the
refresh token on the server. **Settings** > **Account** lists signed-in devices with **Sign out** for each, which the
web needs anyway.

### Push notifications

| Platform | How pushes arrive                                                                                                                                              |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android  | **FCM** through a push relay we run (below), or **UnifiedPush** (for example ntfy) when the device has a distributor app; UnifiedPush needs no Google services |
| iOS      | **APNs** through the same relay for the native app (needs the Apple account); web push for the installed web app on iOS 16.4+ until then                       |
| Desktop  | The OS notification centre while the app runs; web push otherwise                                                                                              |

FCM only accepts messages signed with the credentials of whoever publishes the app, and a self-hosted server can't hold
ours, so Android pushes go through a **push relay**:

1. The app registers its device token with the server it signed in to (`POST /api/push/devices`).
2. When the server notifies someone, it sends the relay a minimal payload: the device token, a title, a short body
   and a link. Nothing else from the ticket.
3. The relay authenticates the server (managed workspaces: built in; self-hosted: a free relay key from the control
   plane, rate-limited), then delivers through FCM or APNs.

UnifiedPush goes straight from the server to the person's distributor, with no relay. Self-hosters who build their own
APK can use their own FCM project instead.

What a push may contain follows the rules for people outside the team, and admins choose how much ticket text goes into
pushes at all (title only, or title and first line).

The relay is `apps/push-relay`, a Cloudflare Worker. APNs only speaks HTTP/2, which the Workers runtime doesn't: a
deployed Worker's requests go through Cloudflare's network, which is reported to reach APNs, but `wrangler dev` can't,
and this is unverified until the Apple account exists. The same relay runs on Node with `node:http2` as the fallback
for iOS.

### Distribution

Every platform is built from the start, ready for its store. Publishing waits for the paid accounts; until then the
free channels below are what people use.

| Platform | Built                                                                                     | Free channel now                                                            | When the account exists                                                                 |
| -------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Android  | Signed APK and AAB                                                                        | APK sideloaded from GitHub Releases and the Tenzi site; in-app update check | Upload the AAB to Google Play                                                           |
| iOS      | Native app (Tauri iOS), built for the simulator in CI and for devices once signing exists | The web app installed to the home screen (PWA), with web push on iOS 16.4+  | Sign, upload to TestFlight, then the App Store                                          |
| Windows  | Installer                                                                                 | GitHub Releases, unsigned (SmartScreen warning)                             | Code signing (e.g. Azure Trusted Signing), Microsoft Store optional                     |
| macOS    | App bundle                                                                                | GitHub Releases, unsigned (right-click **Open**)                            | Developer ID signing and notarisation (Apple Developer Program), Mac App Store optional |
| Linux    | AppImage, deb, rpm                                                                        | GitHub Releases                                                             | —                                                                                       |

- **The Android signing key is permanent.** Android installs an update only if it's signed with the same key, so it's
  generated once, backed up offline, and kept as a CI secret. Losing it means everyone reinstalls. Google Play can
  use the same key as the upload key.
- **Store-ready from day one:** privacy policy, account deletion in the app (exists), store listings and screenshots,
  data-safety and privacy-label answers are kept in `apps/native/store/`, so publishing is filling in forms.
- **F-Droid**, a free store for open-source apps, is possible for a build without FCM (UnifiedPush only).
- The apps never sell anything: workspaces and plans are bought on the web, as the stores require.

### CI for the apps

- On every pull request: Rust format, clippy and tests; the shell builds on Linux.
- On a version tag: desktop bundles for macOS (arm64 and x64), Windows and Linux via `tauri-action`; Android APK and
  AAB; an iOS simulator build. Everything is attached to a GitHub release with `latest.json` for the updaters.
- **Signing and uploads switch on by themselves** when their secrets exist, and are skipped with a notice otherwise:
  Android keystore, Apple certificates and API key (device builds, notarisation, TestFlight), Windows signing, Play
  upload key.
- Keys live in GitHub environment secrets, never in the repository.

## Database

Ticketer stays on SQLite: D1 on Cloudflare, libsql on Node. Each hosted workspace has its own D1 database, and D1's
10 GB limit applies per workspace, which is far more than a support desk of any normal size uses. Large attachments
live in R2, not the database. Queries keep within D1's 100-bound-parameter limit (`inList`, chunked inserts).

## User management

The hosted service needs more than today's roles and invitations. In this repository:

| Feature          | Notes                                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Profiles         | Display name separate from the unique username, avatar upload, time zone, language                                      |
| Account security | TOTP two-factor and passkeys; signed-in devices with remote sign-out; sign-in history                                   |
| Admin controls   | Suspend instead of delete; resend invitations; admin-triggered password reset; last active; filters and paging          |
| Groups           | Named groups of team members (Billing, Mobile) to route tickets, mention many people and page on call                   |
| Audit log        | Admin actions (roles, settings, tokens, apps, deletions) recorded with who and when, under **Settings** > **Audit log** |
| SCIM             | Provisioning from an identity provider for larger customers, after the above                                            |

## Phases

| Phase | Work                                                                                                                             | Size |
| ----- | -------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 0     | Merge the open pull requests; finish the move to `ChibaLLC` (secrets, GitHub App, image name, links).                            | S    |
| 1     | Monorepo move; oxlint, Prettier, structure lint, Vitest, Playwright, hooks; CI on the new layout                                 | M    |
| 2     | Native shell for desktop: server picker, OAuth sign-in with PKCE, keychain, realtime with tokens, tray, updater                  | L    |
| 3     | User management: profiles, avatars, devices, two-factor, suspend, audit log                                                      | L    |
| 4     | Managed mode and entitlements; storage prefix; base path support (routing, cookies, links); migration rules in CI                | M    |
| 5     | Android and iOS apps (store-ready; Android sideloaded and iOS as a web app until the accounts exist); push relay and UnifiedPush | L    |
| 6     | Groups, SCIM, calls RFC                                                                                                          | —    |

Phases 2 and 3 can run in parallel once the monorepo exists. The private control plane is built alongside phase 4.

## Open questions

1. **Domain.** `tenzi.app` once bought; workspaces then move from `tenzi-app.chiba.llc/<slug>` with redirects.
2. **Push relay for self-hosters.** Free with a rate limit (proposed), paid, or not offered (self-hosters build their
   own app)?
3. **Minimum supported versions.** Proposed: Windows 10, macOS 12, Ubuntu 22.04, Android 8 (API 26), iOS 16.4 (web app).
4. **Google sign-in.** Do we want it on the hosted service? (Without the App Store, Sign in with Apple isn't required.)
5. **Prettier or oxfmt.** Start with Prettier (proposed) or try oxfmt now and accept gaps in Vue formatting?
