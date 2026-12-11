# Protect forms from bots

This page explains how to add a "not a robot" check to the forms anyone can use without an account, using Cloudflare
Turnstile or Google reCAPTCHA. It also lists the [limits](#limits-on-sign-in-and-account-forms) Ticketer always
applies to sign-in and the account forms.

With bot protection on, the check appears on these forms:

| Form | Who sees the check |
| --- | --- |
| **Create account** | People signing up without an invitation. Invited people and the first admin don't. |
| **Forgot your password?** | Everyone. |
| **Report an issue** (`/tickets/new`) | Visitors who aren't signed in, on their first ticket or chat. |
| **Chat with support** | Visitors who aren't signed in, on their first message. |

People who are signed in, including visitors who already opened a ticket or chat in that browser, never see it.

## Before you begin

Get a site key and a secret key from one of these providers:

- **Cloudflare Turnstile**: free, and usually invisible to people. In the Cloudflare dashboard, go to **Turnstile**,
  select **Add widget**, and add your site's hostname, such as `tickets.example.com`. Widget mode **Managed** works
  well.
- **Google reCAPTCHA v2**: the "I'm not a robot" checkbox. In the
  [reCAPTCHA admin console](https://www.google.com/recaptcha/admin/create), choose **Challenge (v2)**, then **"I'm not
  a robot" Checkbox**, and add your hostname. reCAPTCHA v3 and Enterprise keys don't work.

## Turn on bot protection in Settings

1. Open **Settings**, then **Bot protection**.
2. Under **Provider**, select **Cloudflare Turnstile** or **Google reCAPTCHA v2**.
3. Enter the **Site key** and the **Secret key**.
4. Select **Save**.
5. Under **Try it**, complete the check and select **Verify**. **It works** means the two keys belong together.

The secret key is encrypted before it's saved and is never shown again. To replace it, enter a new one; to keep it,
leave the field empty.

To turn bot protection off, select **Off** under **Provider** and select **Save**.

## Turn on bot protection with environment variables

Set these variables on the server:

```sh
NUXT_CAPTCHA_PROVIDER=turnstile   # or recaptcha, or none
NUXT_CAPTCHA_SITE_KEY=0x4AAAAAAA…
NUXT_CAPTCHA_SECRET_KEY=0x4AAAAAAA…
```

Each variable takes precedence over its field in **Settings**, which then shows a lock. You can mix them, for example
the provider and site key in Settings and the secret key in a secret environment variable. On Cloudflare, add the
secret key with `wrangler secret put NUXT_CAPTCHA_SECRET_KEY`.

## How the check works

- The browser gets a token from the provider and sends it with the form. Ticketer asks the provider whether the token
  is genuine before it creates the account, guest, ticket or chat.
- Each token works once. If a form is rejected, the check resets so the person can try again.
- If only one key is set, the check isn't shown and forms aren't checked. **Settings** shows what's missing.
- If the provider rejects your keys or can't be reached, forms show **The robot check is unavailable right now** and
  aren't accepted, so bots can't slip through. The server log shows the reason under the tag `[captcha]`.

## Limits on how fast people post

The check runs before a visitor's first ticket or chat. After that, Ticketer limits how fast anyone outside the team,
signed in or not, can post. Each limit counts per account and per network address, so new guest accounts from one
address don't get around it:

| What | Limit |
| --- | --- |
| New tickets | 5 an hour |
| New support chats | 5 an hour |
| Replies on tickets | 30 in 10 minutes |
| Chat messages | 40 in 10 minutes |

Over a limit, the person sees **You've sent a lot of … in a short time** with how long to wait. The team is never
limited.

## Limits on sign-in and account forms

Ticketer also limits how often anyone, team included, can guess at a password or a link, and how often the account
forms can be used. These limits are always on, with or without bot protection:

| What | Limit | Counted per |
| --- | --- | --- |
| Wrong passwords on **Sign in** | 10 in 15 minutes | Account (email address) |
| Wrong passwords on **Sign in**, across accounts | 30 in 15 minutes | Network address |
| Wrong codes or passkeys at the two-factor step of **Sign in** | 5 in 15 minutes | Account |
| Wrong codes or passkeys at the two-factor step, across accounts | 30 in 15 minutes | Network address |
| Failed **Sign in with a passkey** attempts | 30 in 15 minutes | Network address |
| Passkey prompts started (sign-in and two-factor step) | 60 in 10 minutes | Network address |
| Wrong **Current password** when changing it, or when confirming it before a security change | 5 in 15 minutes | Account |
| **Forgot your password?** requests | 5 an hour per email address, 20 an hour per network address | Email address and network address |
| Invalid password reset links | 10 in 15 minutes | Network address |
| **Create account** attempts | 20 an hour | Network address |
| New guest accounts (a visitor's first ticket or chat) | 20 an hour | Network address |
| Username checks while signing up | 120 in 10 minutes | Network address |
| Unknown access tokens, API keys, login links and launch link signatures | 30 in 15 minutes | Network address |
| OAuth token requests from AI assistants and apps | 30 in 10 minutes | App and network address |

Over a limit, the form shows **Too many attempts. Try again in N minutes.** and the API answers `429` with a
`Retry-After` header in seconds. Each limit ends by itself when its time is up.

For sign-in, only wrong passwords count. A successful sign-in clears that account's count, and so does resetting the
password. An email address nobody uses is counted and answered exactly like a real one, so the limit doesn't tell
anyone which accounts exist.

## Which network address is counted

On Cloudflare, the address is the one Cloudflare saw. On Node and Docker, Ticketer uses the address that connects to
it, and ignores `X-Forwarded-For` unless you set `NUXT_TRUST_PROXY`: anyone can send that header, so believing it by
default would let one person look like many.

Behind a reverse proxy or Cloudflare Tunnel, every request connects from the proxy, so everyone shares one address and
one person's wrong passwords could pause sign-in for everyone. Set `NUXT_TRUST_PROXY` to fix it; see
[Run with Docker](/guide/docker#run-behind-a-reverse-proxy). Until you do, the server log warns:

```text
[rate-limit] requests come through a proxy but NUXT_TRUST_PROXY is not set, so everyone shares the proxy address in rate limits.
```

## Troubleshooting

### The check doesn't appear

- Check that **Settings → Bot protection** shows **Protected by …**. If it shows **Not active yet**, add the missing
  key.
- Ad and script blockers can block the provider. The form then says the check couldn't load.

### Verify fails with "The provider rejected the keys"

The site key and secret key don't belong together, or the hostname isn't on the widget. Copy both keys again from the
same widget, and check its hostnames.

### People see "The robot check expired or failed"

The token expired, typically after a few minutes on the page, or the provider decided the visitor is a bot. Completing
the check again fixes it.

## What's next

- [Control who can sign up](/admin/sign-up)
- [Run with Docker behind a reverse proxy](/guide/docker#run-behind-a-reverse-proxy)
- [Environment variables](/reference/environment-variables#bot-protection)
