# Monitor services and get alerts

This page shows how to make Ticketer check that your websites and APIs are up, show them on the public status page,
and alert people when one goes down. It covers adding monitors, alert channels, the status page, and how long history
is kept.

## Before you begin

- To add or change monitors and alert channels, you're signed in as an admin. Everyone on the team can see
  **Monitoring**.
- The addresses you check can be reached from the internet. Private and local addresses are refused unless the server
  sets `NUXT_WEBHOOKS_ALLOW_PRIVATE_NETWORK`.

## Add a monitor

1. Select **Monitoring** in the sidebar, then **Add monitor**.
2. Enter a **Name** and the **URL** to check, and choose the **Method** (`GET`, `HEAD` or `POST`).
3. Set how it's checked:

   | Field | Default | Meaning |
   | --- | --- | --- |
   | **Check** | Every minute | How often: every 1, 2, 5, 10 or 30 minutes, or every hour |
   | **Down after** | 2 | Failed checks in a row before it counts as down, so one blip doesn't alert anyone |
   | **Timeout (ms)** | 10000 | No answer within this time is a failure |
   | **Up when status ≥ / ≤** | 200–399 | Which HTTP status codes count as up |
   | **Degraded above (ms)** | None | Up but slower than this shows as **Degraded** |
   | **Also check the response text** | Off | Up only when the response contains, or doesn't contain, some text |
   | **Request headers** | None | For example `Authorization: Bearer …`. Stored encrypted; leave empty when editing to keep them. |

4. Under **Alerts**, choose the channels to alert, and optionally **Remind every** so many minutes while it stays
   down.
5. To show it to the public, select **Show on the public status page**, and optionally give a **Public name**.
6. Select **Try it** to run one check now, then **Add monitor**. The first scheduled check runs within a minute.

Select a monitor to see its response times over the last day and its outages. **Edit** and **Delete** are there too;
deleting removes its history.

## Add an alert channel

Select **Monitoring** > **Alert channels** > **Add channel**, choose the **Type**, and enter what it needs:

| Type | You enter |
| --- | --- |
| **Slack**, **Discord**, **Microsoft Teams** | The incoming webhook URL from the app |
| **Mattermost** | The incoming webhook URL, and optionally a channel |
| **Telegram** | A bot token from @BotFather, and the chat ID |
| **ntfy** | The topic URL, such as `https://ntfy.sh/acme-alerts`, and a token for protected topics |
| **Email** | Addresses, one per line. Uses Ticketer's [email setup](/admin/email). |
| **WhatsApp (Meta)** | From the WhatsApp Cloud API: the phone number ID, an access token, the numbers to alert, and an approved template name. Without a template, WhatsApp only delivers to people who messaged the number in the last 24 hours. |
| **WhatsApp or SMS (Twilio)** | Account SID, auth token, the sending number (`whatsapp:+…` for WhatsApp) and the numbers to alert |
| **Apprise** | The address of your [Apprise API](https://github.com/caronc/apprise-api) server, and Apprise URLs or a stored key. Apprise reaches PagerDuty, Opsgenie, Pushover, Signal, Matrix, SMS gateways and 100+ more. |
| **Signed webhook** | A URL. Ticketer signs each alert like its [webhooks](/integrate/webhooks#check-the-signature) and shows the signing secret once. |
| **Custom HTTP request** | A URL, method, headers and body. Use placeholders in each: `{{monitor}}`, `{{status}}` (`down` or `up`), `{{kind}}` (`down`, `up`, `reminder`, `test`), `{{error}}`, `{{url}}`, `{{since}}`, `{{downFor}}` (minutes), `{{message}}` and `{{link}}`. With a JSON content type, values are escaped for JSON. |

Keys and tokens are stored encrypted and never shown again. To change where a channel goes, add a new one and delete
the old one.

Select **Send test** to check a channel. A failed attempt shows under the channel with the reason. The switch turns a
channel off without removing it.

An alert says which monitor is down, since when, and why. When it's back up, the alert says for how long it was down.

## The public status page

Monitors marked **Show on the public status page** appear under **Services** on the public home. Each shows
**Operational**, **Degraded** or **Down**, its uptime over 90 days, and one bar a day. Hover over a bar for that day's
uptime and downtime. When public issues are open, they come first and services follow; otherwise services come first.

The status page never shows addresses, errors or response times, and updates within a minute.

## History and storage

| What | Kept |
| --- | --- |
| Each check | 7 days |
| Hourly totals | 90 days |
| Daily totals and outages | For good |

Uptime figures come from the totals, so the status page stays fast as history grows. At one check a minute, each
monitor adds 1,440 rows a day for a week, then about one row a day. On Cloudflare's free D1 plan, keep the number of
every-minute monitors modest, since each check is a database write.

## Events

When a monitor goes down or comes back, Ticketer records `monitor.down` or `monitor.up`. [Webhooks](/admin/webhooks)
can subscribe to them, so other tools can react too.

## What's next

- [Send events to other tools](/admin/webhooks)
- [Set up email](/admin/email)
- [Public issues](/use/public-issues)
