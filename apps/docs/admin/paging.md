# Set up paging

This page shows admins how to set up personal paging: the Telegram bot people connect to, reminders and escalation,
what pages to personal channels may say, and who linked what. People choose what pages them themselves; see
[Get paged](/use/paging).

Paging to people's own channels works beside [alert channels](/admin/monitoring#add-an-alert-channel), the shared
places (a Slack channel, a Telegram group) that monitors and urgent tickets alert. Both keep working.

## Before you begin

- You're signed in as an admin.
- For Telegram: this site has a public `https://` address that Telegram can reach. Set `NUXT_SITE_URL` to it. On
  Cloudflare this is your Worker's address; on Docker, the address of your reverse proxy.
- For Telegram: a Telegram account, to create the bot.

ntfy, browser push and the phone app need no setup here.

## Connect the Telegram bot

1. In Telegram, open [@BotFather](https://t.me/BotFather), send `/newbot`, and follow the steps. Copy the token it
   gives you, such as `123456789:AA…`.
2. In Tenzi, go to **Settings** > **Paging settings**.
3. Under **Telegram bot for personal pages**, paste the token in **Bot token**, and select **Connect**.

Tenzi checks the token, registers a webhook at `/api/hooks/telegram/<random id>` with a random secret, and stores
the token and the secret encrypted. The page then shows **Connected as @your_bot**. People can now select **Connect
Telegram** under **Account** > **Paging**.

To keep the token out of the database, set `NUXT_TELEGRAM_BOT_TOKEN` instead, and select **Connect** with the field
empty. See [Environment variables](/reference/environment-variables#paging).

| Action                                 | Effect                                                                                                                        |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Reconnect**                          | Registers the webhook again with a new secret. Use it after changing the site's address, or to rotate the secret. Links stay. |
| **Reconnect** with another bot's token | Switches bots. Everyone's Telegram link is removed: people connect the new bot themselves.                                    |
| **Remove**                             | Removes the webhook and everyone's Telegram link. Pages keep going to people's other channels.                                |

How the webhook is protected:

- Each update must come to the random path and carry the secret in Telegram's `X-Telegram-Bot-Api-Secret-Token`
  header. Anything else is refused.
- Each update is handled once, even if Telegram sends it again.
- Telegram accounts are linked only through a one-time code: 128 random bits in the `t.me/<bot>?start=<code>` link,
  valid 10 minutes, used once, and stored only as a hash. Tenzi keeps the Telegram user ID, not the username, which
  can change.
- Buttons work only for the Telegram account linked to an admin or member. Viewers get pages without buttons.
- Each Telegram account can press buttons at most 30 times a minute.

Telegram sends updates by webhook only, so the bot works on Cloudflare Workers and on Node. On a Node server without a
public address, Telegram can't reach the webhook: **Connect** fails and says so. Use ntfy or push instead.

## Reminders and escalation

Under **Settings** > **Paging settings** > **Reminders and escalation**:

| Setting                                          | Default | Meaning                                                                                  |
| ------------------------------------------------ | ------- | ---------------------------------------------------------------------------------------- |
| **Remind Critical every (min)**                  | 5       | An unacknowledged Critical page repeats to the people it reached. 0 turns reminders off. |
| **Remind Urgent every (min)**                    | 15      | The same for Urgent pages.                                                               |
| **Escalate unacknowledged pages to every admin** | On      |                                                                                          |
| **Escalate after (min)**                         | 10      | Minutes after a page opens, if nobody acknowledged it.                                   |

An escalation goes once to every admin, on every channel they have, whatever their preferences. A Critical escalation
goes through quiet hours; an Urgent one waits for them to end. If a page went only to admins in the first place,
because nobody else takes it, it isn't escalated again.

Reminders, escalations and retries run on the every-minute job, so they're precise to about a minute.

## Personal channels

Under **Settings** > **Paging settings** > **Personal channels**:

| Setting                                       | Default    | Meaning                                                                                                                                                                                                               |
| --------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **People may choose Standard content**        | On         | People may choose **Standard** for their own pages: the title, the reporter's display name and the first 300 characters of the description, besides the severity, reference and link. Off: everyone gets **Minimal**. |
| **Acknowledge from links without signing in** | On         | The **Acknowledge** and **Resolve** buttons in ntfy and browser push work from a lock screen. Off: the link asks the person to sign in first.                                                                         |
| **Only ntfy topics on**                       | Any server | An address such as `https://ntfy.example.com`: people can only add topics there.                                                                                                                                      |

Pages to personal channels never contain email addresses, internal notes, attachments or linked tasks, at any level.
Telegram, ntfy and the push services keep what they receive under their own terms, and text a customer typed can
contain anything, so keep **Standard** off if that matters for your team. Deleting a customer's data in Tenzi can't
delete pages already delivered.

Signed links act as the person the page was sent to, or as whoever is signed in. Each works once, for 24 hours, only
for its page and action. Opening one in a browser shows a confirmation; only the confirmation's button acts, so link
previews can't acknowledge anything.

ntfy topic addresses are checked like webhook addresses: no private or local addresses unless the server sets
`NUXT_WEBHOOKS_ALLOW_PRIVATE_NETWORK`.

## Linked accounts

**Settings** > **Paging settings** > **Linked accounts** lists each person's Telegram chats and ntfy topics, with the
Telegram username or the topic's address. It never shows chat IDs or topic tokens. Select **Unlink** to remove one,
for example after someone loses their phone; they're told in the app.

## Limits

| Limit                                 | Value                                                                                                     |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Messages to one person on one channel | 10 in 10 minutes; then one "More pages are waiting" message, then nothing until the 10 minutes pass       |
| Retries of a delivery that failed     | 1, 2, 5, 10 and 20 minutes later, then it gives up and tells the person and the admins in the app         |
| **Page the team**                     | 10 times an hour per person                                                                               |
| Each run of the every-minute job      | Up to 50 retries, and reminders or escalations for up to 20 pages, Critical first; the next run continues |

Customers' urgent tickets page people within the same [limits for customers](/admin/monitoring#limits) as alert
channels. A guest's urgent ticket pages only with **Page for guests' urgent tickets** on. A ticket that isn't paged
shows **Not paged** with **Page the team**, so someone on the team decides. AI doesn't check urgency before paging yet.

## Monitors

Each monitor has a **Severity** for its pages: **Critical** (default) or **Urgent**. Set it in the monitor's form,
under **Alerts**. People who chose **Ones I follow** are paged for the monitors they follow. See
[Monitor services and get alerts](/admin/monitoring).

## What's recorded

- The **Audit log** records connecting and removing the Telegram bot (with the bot's username), changes to these
  settings, and unlinking someone's channel.
- `page.opened`, `page.acknowledged`, `page.escalated` and `page.resolved` events go to
  [webhooks](/admin/webhooks), without message text or email addresses. See
  [Receive webhooks](/integrate/webhooks#events).

## What's next

- [Get paged](/use/paging)
- [Monitor services and get alerts](/admin/monitoring)
- [Environment variables](/reference/environment-variables#paging)
