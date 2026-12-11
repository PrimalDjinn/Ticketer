# Troubleshooting

This page lists problems you might run into when you deploy or run Ticketer, with the messages you see and how to fix
them.

Most fixes start in the server log. On Docker, run `docker compose -f docker-compose.prod.yml logs ticketer`. On
Cloudflare, open the Worker's logs in the dashboard, or run `pnpm exec wrangler tail`. Log lines start with a tag such
as `[mail]`, `[oidc]`, `[integrations]`, `[migrations]` or `[bootstrap]`.

## The app doesn't start or answers 500

### `NUXT_APP_SECRET` is missing or too short

**Docker:** the container exits with:

```text
Missing required setting: NUXT_APP_SECRET (generate one with: openssl rand -base64 32)
```

**Node or Cloudflare:** requests fail with `500` and the message:

```text
`appSecret` is not set. Set `NUXT_APP_SECRET` to at least 32 characters, or pass a secret explicitly.
```

Set `NUXT_APP_SECRET` to at least 32 characters, for example the output of `openssl rand -base64 32`. On Cloudflare,
run `pnpm exec wrangler secret put NUXT_APP_SECRET`.

If the message says `appSecret` was set to a number, an array or another non-string type, the value looked like JSON.
Generate a new value with `openssl rand -base64 32`.

### The database isn't reachable

`GET /healthz` returns `{"ok":true}` when the database answers, and `503` with the error otherwise. The Docker health
check uses it. Under a path set with `NUXT_APP_BASE_URL`, it's at that path, such as `/support/healthz`.

## Everyone was signed out, or saved secrets stopped working

`NUXT_APP_SECRET` changed. Sessions are sealed with it, and secrets saved in Settings are encrypted with a key derived
from it. The log shows:

```text
[secrets] a stored secret could not be decrypted; was NUXT_APP_SECRET changed? Re-enter it in Settings.
```

Either restore the previous value, or:

1. In **Settings** > **Sign-in**, enter the client secret again. Until then, the page shows
   `The stored client secret cannot be read (was NUXT_APP_SECRET changed?). Enter it again.`
2. In **Settings** > **Email**, enter the SMTP password again.
3. In **Settings** > **Integrations**, rotate every app's credentials and update the apps. Their signed links fail
   with `launch_signature` until you do.
4. Nothing to do for push notifications: Ticketer replaces its Web Push key, and browsers subscribe again by
   themselves. See [Push notifications stopped working for everyone](#push-notifications-stopped-working-for-everyone).

Adding or changing `NUXT_APP_BASE_URL` also signs everyone out once, because the sign-in cookie is named after the
path. Saved secrets aren't affected.

## Email isn't sent

Until email is set up, Ticketer logs each message instead of sending it, including the full text with the link:

```text
[mail] no sender address configured; not sending { to: '…', subject: 'Reset your Ticketer password', text: '…' }
[mail] no mail transport configured; not sending { … }
```

Copy the link from `text` to help someone right away, then fix the setup:

| Log message | Cause | Fix |
| --- | --- | --- |
| `no sender address configured` | No **From address** and no `NUXT_MAIL_FROM`. | Set one in **Settings** > **Email**. |
| `no mail transport configured` on Node | No SMTP server in Settings and no `NUXT_MAIL_SMTP_URL`. | [Set up SMTP](/admin/email#set-up-smtp-on-node-or-docker). |
| `no mail transport configured` on Cloudflare | The Worker has no `EMAIL` binding. | Build with `CF_SEND_EMAIL=true` or add the binding to `wrangler.jsonc`, then deploy. |
| `sending failed` | The SMTP server or Cloudflare refused the message. The log includes the reason. | Check credentials, port and security, or that the sender's domain is onboarded to Email Sending. |

Use **Send test** in **Settings** > **Email** to see the error directly. Invitation links are also shown to the admin
on screen, so you can send them by hand.

## Links point to the wrong address

Ticketer builds the links it sends (invitations, password resets, notifications, integration login links) from
`NUXT_SITE_URL` when it's set, else from the request's `Host` header and the `X-Forwarded-Proto` header, followed by
`NUXT_APP_BASE_URL`. Set `NUXT_SITE_URL` to your public origin, such as `https://tickets.example.com`. Without it,
behind a reverse proxy, make the proxy pass the original `Host` header and set `X-Forwarded-Proto`.

The single sign-on callback always uses the request's host, so people return to where they started. If the proxy
changes the host, set `NUXT_OIDC_REDIRECT_URL` to the public callback URL.

If links miss the path Ticketer is served at, set `NUXT_APP_BASE_URL`; see
[Serve Ticketer under a path](/guide/docker#serve-ticketer-under-a-path).

## A script or widget added to the pages doesn't run

Pages carry a Content-Security-Policy that only runs scripts from Ticketer's own host and the bot-protection
provider. A script that something else adds to the pages, such as analytics injected by a proxy, is blocked, and the
browser console shows `Refused to execute inline script` or `Refused to load the script`. Set
`NUXT_CONTENT_SECURITY_POLICY=report-only` to only report these in the console, or `off` to send no policy. See
[Environment variables](/reference/environment-variables#security).

## Push notifications stopped working for everyone

Ticketer creates its Web Push key pair the first time someone turns push on, and stores the private key encrypted with
a key derived from `NUXT_APP_SECRET`. If that secret changes, Ticketer can't read the old key. On the next push, it
creates a new key pair and deletes every push subscription, because they belonged to the old key. The log shows:

```text
[push] the Web Push key could not be decrypted (NUXT_APP_SECRET changed?); creating a new one; browsers re-subscribe the next time they open Ticketer
```

Nobody needs to do anything. The next time someone opens Ticketer while signed in, their browser notices the new key
and subscribes again, as long as notifications are still allowed for the site. Notifications created before that
aren't pushed to them, but they still appear in the app and, for people who want them, by email.

For one person whose push notifications don't arrive, see
[Get notifications](/use/notifications#push-notifications-don-t-arrive).

## Single sign-on errors

When single sign-on fails, the person lands on the sign-in page with `?error=oidc_<code>`. The log has the details,
for example `[oidc] single sign-on refused (unverified_email): …` or `[oidc] single sign-on failed …`.

| Code | Shown as | Cause | Fix |
| --- | --- | --- | --- |
| `oidc_disabled` | Single sign-on is not set up | Single sign-on is off or incomplete. | Check **Settings** > **Sign-in** for a problem message. |
| `oidc_state` | That sign-in took too long | The sign-in took more than 10 minutes, was started in another browser, the browser dropped the sign-in cookie, or the issuer changed during sign-in. | Try again in one browser. Make sure the callback URL uses the same host the person started on. |
| `oidc_denied` | Sign-in was cancelled | The provider returned an error, for example the person declined consent or isn't allowed to use the application. | Check the application's access policy at the provider. The log includes the provider's error. |
| `oidc_failed` | Single sign-on failed | Discovery, the token exchange or ID token validation failed. | See the next table. |
| `oidc_unverified_email` | Your email is not verified | An account with that email exists, but the provider didn't send `email_verified: true`. | Make the provider send a verified email, or have the person sign in with their password. |
| `oidc_no_email` | No email address was shared | The provider sent no email address. | Add the `email` scope, and make sure the user has an email at the provider. |
| `oidc_no_access` | You do not have access yet | **Role for new people** is **Nobody**, and the person has no invitation and no mapped group. | Invite them, or add them to a mapped group. |
| `oidc_suspended` | Your account is suspended | An admin suspended the account. | Reactivate it under **Members**; see [Manage members' accounts](/admin/members#reactivate-an-account). |
| `oidc_invite_used` | Your invitation was already used | Two sign-ins used the same invitation at once. | Sign in again. |

Common log messages behind `oidc_failed`:

| Log message | Fix |
| --- | --- |
| `The provider calls itself "…", which does not match the configured issuer "…"` | Use the issuer exactly as the provider's discovery document states it. |
| `Could not reach …/.well-known/openid-configuration` or `… answered 404` | Check the issuer URL. Use **Test connection**. |
| `The token endpoint answered 400: invalid_grant` or `invalid_client` | Check the client ID and secret, and that the redirect URI at the provider is exactly the **Callback URL**. |
| `No key in the provider's key set matches the ID token` | The ID token's key isn't in the provider's published key set. Check the provider's signing key settings. |
| `Unsupported ID token algorithm …` | Choose a signing algorithm Ticketer supports, such as RS256 or ES256. See [Set up single sign-on](/admin/single-sign-on). |
| `The ID token uses HS256 but no client secret is configured` | Enter the client secret, or configure an asymmetric signing key at the provider. |
| `The ID token has expired` or `was issued in the future` | Fix the server clock. Ticketer allows 60 seconds of skew. |
| `The ID token is meant for another client` | The client ID in Ticketer doesn't match the application at the provider. |

If the provider shows its own error page about the redirect URI, register the **Callback URL** from **Settings** >
**Sign-in** exactly, including the scheme and any trailing path.

## "Too many attempts"

A form shows **Too many attempts. Try again in N minutes.**, or a request gets `429` with a `Retry-After` header.
Ticketer pauses sign-in, password reset, sign-up and similar forms after too many attempts; see
[the limits](/admin/bot-protection#limits-on-sign-in-and-account-forms). Each pause ends by itself.

- **Someone is locked out at the code step.** Their account had 5 wrong two-factor codes in 15 minutes. See
  [Two-factor sign-in](#two-factor-sign-in).
- **One person is locked out of sign-in.** Their account had 10 wrong passwords in 15 minutes. They can wait, or
  select **Forgot password?**: resetting the password lifts the pause. The log has a `[auth] sign-in failed` line,
  with the address, for each wrong password.
- **Everyone is locked out at once, on Node or Docker.** Ticketer is behind a proxy and counts everyone as the proxy's
  address, so a few people's mistakes add up. The log shows
  `requests come through a proxy but NUXT_TRUST_PROXY is not set`. Set `NUXT_TRUST_PROXY`; see
  [Run behind a reverse proxy](/guide/docker#run-behind-a-reverse-proxy).
- **Sign-in links from an app fail with `launch_limited`.** Too many unknown login links or wrong signatures came from
  that network address. Fix the app's signing (see [Integration links fail](#integration-links-fail)) and wait 15
  minutes.

## Two-factor sign-in

| Problem | What to do |
| --- | --- |
| **That code isn't right** | Check that the phone's time is set automatically: codes change every 30 seconds and Ticketer accepts one step either side. Make sure you use the entry for this site in the app. |
| **That code was already used. Wait for the next one.** | Each code works once. Wait for the app to show a new one. |
| **This sign-in expired. Start again.** | The second step must be done within 10 minutes, and a password change or a reset by an admin cancels it. Sign in again. |
| Lost your phone | Select **Use a recovery code** and enter one of the codes you saved. Then remove the old app and set up a new one on the **Account** page. |
| Lost your phone and your recovery codes | Ask an admin to reset your two-factor sign-in ([Require two-factor sign-in](/admin/two-factor#reset-someone-s-two-factor-sign-in)). |
| **Too many attempts** at the code step | 5 wrong codes in 15 minutes pause the second step for that account. Wait, then try again. Resetting the password doesn't lift this pause. |
| A passkey isn't offered, or **Passkeys need a secure address** | Passkeys work only over `https` (or `http://localhost`) and only on the address they were added on. If your site moved to a new address, sign in with your password and a code or recovery code, then add the passkey again. |
| The setup page keeps coming back | Your team requires two-factor sign-in. Add an authenticator app or a passkey on that page; then select **Continue**. |

## Integration links fail

The person lands on `/auth/login?error=launch_<reason>`, and the log has a line tagged `[integrations]` with the
reason. See [Errors](/integrate/errors#browser-link-errors).

## The first admin wasn't created

The log explains why `NUXT_ADMIN_EMAIL` was ignored:

| Log message | Fix |
| --- | --- |
| `Initial admin not created: NUXT_ADMIN_PASSWORD must be at least 8 characters` | Use a longer password. |
| `Initial admin not created: …` naming another rule | Fix that value. Both `NUXT_ADMIN_EMAIL` and `NUXT_ADMIN_PASSWORD` must be set. |
| `Initial admin not created: the username "admin" is taken; set NUXT_ADMIN_NAME` | Set `NUXT_ADMIN_NAME` to a free username. |

If an account with that email already exists, nothing happens and nothing is logged. On Docker and Node, use
[`pnpm admin`](/reference/cli) to promote it.

## Database and migrations

Migrations run before the first request is served, on Node, Docker and Cloudflare alike. The log shows `[migrations] ✔ applied <name>` for each one. If a migration fails, the log
shows `[migrations] failed` and requests wait or fail; the next request tries again.

### On Cloudflare

- `[nuxt-hub] DB binding not found`: the Worker has no `DB` binding. Build with `pnpm build:cloudflare` and deploy
  with the generated config, which `wrangler deploy` picks up from `apps/web/.output/server/wrangler.json`.
- To apply migrations yourself, run `pnpm cf:migrate` after `pnpm build:cloudflare`. It runs
  `wrangler d1 migrations apply DB --remote` with the generated config. The Worker and Wrangler record applied
  migrations in the same `_hub_migrations` table, so you can use both.

### On Node: `URL_SCHEME_NOT_SUPPORTED`

The SQLite driver can't open the database URL. Ticketer reads `LIBSQL_URL` first, then `DATABASE_URL`. A `DATABASE_URL`
left over from another project, such as `postgres://…`, is ignored with this warning:

```text
DATABASE_URL uses "postgres:", which SQLite cannot open; using file:.data/db/sqlite.db. Set LIBSQL_URL to choose the database file.
```

If you still see the error, `LIBSQL_URL` itself has an unsupported scheme. Set it to a `file:` URL, such as
`LIBSQL_URL=file:.data/db/sqlite.db`.

## `pnpm admin` fails

| Message | Fix |
| --- | --- |
| `Cannot find @adonisjs/hash; run this from the app directory …` | Run it with `pnpm admin`, or from `apps/web`. In a source checkout, run `pnpm build:node` first. |
| `No users table in <url>` | Start the app once so it applies migrations, or check `LIBSQL_URL`. |
| `Pass --password when not running interactively` | Pass `--password`, or run in a terminal. |
| `Use at least 8 characters for the password` | Use a longer password. |

## What's next

- [Environment variables](/reference/environment-variables)
- [Set up email](/admin/email)
- [Set up single sign-on](/admin/single-sign-on)
