# Monitor services and get alerts

This page shows how to make Tenzi check that your websites and APIs are up, show them on the public status page,
and alert people when one goes down or when an urgent ticket comes in. It covers adding monitors, alert channels,
paging for urgent tickets, the heartbeat that watches Tenzi itself, the status page, and how long history is kept.

Alert channels are shared places, such as a Slack channel or a Telegram group. People on the team can also be paged on
their own Telegram, ntfy, browser and phone, with **Acknowledge** and escalation: see [Get paged](/use/paging) and
[Set up paging](/admin/paging).

## Before you begin

- To add or change monitors and alert channels, you're signed in as an admin. Everyone on the team can see
  **Monitoring**.
- The addresses you check can be reached from the internet. Private and local addresses are refused unless the server
  sets `NUXT_WEBHOOKS_ALLOW_PRIVATE_NETWORK`.

## Add a monitor

1. Select **Monitoring** under **Operations** in the sidebar, then **Add monitor**. Or select **New** > **Monitor**
   at the top of the sidebar.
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
   down. With no channel that's on, the form warns **No alert channel**: only the in-app notification and people's
   own pages go out.
5. Choose the **Severity** of its pages to people's own channels: **Critical** (default) goes through their quiet
   hours, **Urgent** waits for them to end.
6. To show it to the public, select **Show on the public status page**, and optionally give a **Public name**.
7. Select **Try it** to run one check now, then **Add monitor**. The first scheduled check runs within a minute.

Select a monitor to see its response times over the last day and its outages. **Edit** and **Delete** are there too;
deleting removes its history.

Everyone on the team can select **Follow** on a monitor: its outages then page them if their paging preferences say
**Ones I follow**. Admins and members can select **Page the team** there. While a monitor's page is open, a banner
shows who has it, with **Acknowledge**, **Resolve** and **Timeline**. When the monitor comes back up, its page
resolves. **Paging**, in the sidebar under **Operations**, lists every page that isn't resolved. See [Get paged](/use/paging).

## Add an alert channel

Alert channels are under **Settings** > **Alert channels** (they used to be a tab on **Monitoring**; old links still
work). Members and viewers see the list, read-only, under **Paging** > **Where alerts go**: each channel's name, type,
whether it's on, which tickets it takes, and whether its last delivery failed. They don't see where a channel goes
(addresses, numbers, chat IDs or URLs) or why a delivery failed; only admins do.

Go to **Settings** > **Alert channels** and select **Add channel**. Choose the **Type**, and enter what it needs:

| Type | You enter |
| --- | --- |
| **Slack**, **Discord**, **Microsoft Teams** | The incoming webhook URL from the app |
| **Mattermost** | The incoming webhook URL, and optionally a channel |
| **Telegram** | A bot token from @BotFather, and the chat ID |
| **ntfy** | The topic URL, such as `https://ntfy.sh/acme-alerts`, and a token for protected topics |
| **Email** | Addresses, one per line. Uses Tenzi's [email setup](/admin/email). |
| **WhatsApp (Meta)** | From the WhatsApp Cloud API: the phone number ID, an access token, the numbers to alert, and an approved template name. Without a template, WhatsApp only delivers to people who messaged the number in the last 24 hours. |
| **WhatsApp or SMS (Twilio)** | Account SID, auth token, the sending number (`whatsapp:+…` for WhatsApp) and the numbers to alert |
| **Apprise** | The address of your [Apprise API](https://github.com/caronc/apprise-api) server, and Apprise URLs or a stored key. Apprise reaches PagerDuty, Opsgenie, Pushover, Signal, Matrix, SMS gateways and 100+ more. |
| **Signed webhook** | A URL. Tenzi signs each alert like its [webhooks](/integrate/webhooks#check-the-signature) and shows the signing secret once. |
| **Custom HTTP request** | A URL, method, headers and body. Use placeholders in each: `{{monitor}}`, `{{status}}` (`down` or `up`; for tickets, `urgent` or `emergency`), `{{kind}}` (`down`, `up`, `reminder`, `test`, `ticket`, `summary`), `{{error}}`, `{{url}}`, `{{since}}`, `{{downFor}}` (minutes), `{{message}}` and `{{link}}`; for tickets also `{{ticket}}` (the reference), `{{urgency}}`, `{{title}}`, `{{reporter}}` and `{{excerpt}}`, which are empty at the **Minimal** content level. With a JSON content type, values are escaped for JSON; in the URL, they're URL-encoded. |

Keys and tokens are stored encrypted and never shown again. To change where a channel goes, add a new one and delete
the old one.

Select **Send test** to check a channel, then **Monitor alert** or **Urgent ticket page**. The ticket page is an
example Emergency ticket at the channel's content level. A failed attempt shows under the channel with a short reason:
the HTTP status and a few words, with addresses, numbers, links and tokens left out. The switch turns a channel off
without removing it.

To delete a channel, select the bin icon, then **Delete channel**. The channel stops getting both monitor alerts and
urgent-ticket alerts; monitors that used it keep their other channels.

An alert says which monitor is down, since when, and why. When it's back up, the alert says for how long it was down.

### When a channel fails

If a channel can't send a down or up alert or an urgent ticket page, for example because the service behind it is
unreachable, Tenzi sends it to that channel again 1, 2, 4 and 8 minutes later: up to 5 tries in all. Channels that
already received it don't get it twice. Tenzi stops trying when:

- the channel takes it,
- for a monitor: the monitor changes state again, so a newer alert replaces it; the channel is removed from the
  monitor; or **Checking on** is turned off,
- for a ticket: the ticket is resolved or closed, its urgency is lowered, or the channel no longer takes those tickets,
- the channel is turned off, or
- the 5 tries are used up.

A reminder that no channel took isn't retried on its own: Tenzi tries the next reminder at the next check instead of
waiting a whole interval. The last error shows under the channel on **Alert channels** until a send succeeds.

## Page the team for urgent tickets

Alert channels can also receive tickets opened as, or raised to, **Urgent** or **Emergency**, so they reach someone
who isn't looking at Tenzi.

### Before you begin

- You're signed in as an admin.
- You have at least one alert channel. A channel that reaches a phone, such as ntfy, Telegram or SMS, suits
  **Emergency** tickets.

### Choose which tickets a channel gets

1. Go to **Settings** > **Alert channels**.
2. On the channel, choose the tickets it gets:

   | Option | The channel gets |
   | --- | --- |
   | **Off** (default) | No tickets: monitor alerts only |
   | **Emergency tickets** | Tickets opened as, or raised to, **Emergency** |
   | **Urgent and Emergency tickets** | Both |

3. Choose the content level, which decides how much of the ticket leaves Tenzi:

   | Level | A page contains |
   | --- | --- |
   | **Minimal** (default) | The urgency, the ticket reference and a link, such as "🚨 Emergency ticket 4F2A9KQZ" |
   | **Standard** | Also the title, the reporter's display name and the first 300 characters of the description |

4. Select **Send test** > **Urgent ticket page** to see what the channel receives.

You can also choose both when you add a channel. Pages never contain email addresses, internal notes, attachments or
linked tasks, at any level. Chat services and phone carriers keep what they receive under their own terms, and text a
customer typed can contain anything, so choose **Standard** only for channels whose members may read tickets.

### When a ticket pages

| What happens | Pages |
| --- | --- |
| Someone on the team opens a ticket as Urgent or Emergency, or raises one (also automations, apps and AI triage set to **Apply**) | Always |
| A customer with an account opens one | Within the limits below |
| A guest opens one | Only with **Page for guests' urgent tickets** on (off by default), and within the limits |
| A ticket is raised from **Urgent** to **Emergency** | Again, once |
| A ticket is lowered, or raised again to a level that already paged | Never |

The in-app notification to every admin and member goes out whatever the channels do.

### Limits

Go to **Settings** > **Paging settings** to change the limits for people outside the team. They apply to pages to people's
own channels too ([Set up paging](/admin/paging)):

| Setting | Default | Meaning |
| --- | --- | --- |
| **Page for guests' urgent tickets** | Off | Guests have no account, so anyone can be one |
| **Per customer, an hour** | 1 | Pages from one customer's tickets. A guest counts by network address. |
| **Per customer, a day** | 5 | |
| **All customers, an hour** | 10 | Pages from every customer and guest together |

Past a limit, the ticket isn't paged; it waits in Tenzi, and each channel that takes it gets one summary an hour:
"Urgent tickets from customers are waiting". Setting a limit to 0 stops customers' tickets paging at all.

Each channel also takes at most 20 ticket pages in 10 minutes, whoever opened the tickets. The 21st becomes a summary
("1 more urgent ticket: too many pages for this channel, so it's paused until 14:32 UTC"). Tickets that arrive while
it's paused are held, and when the pause ends the channel gets one more summary with how many came in. Monitor alerts
are never held.

## Watch Tenzi itself

A check can't report its own outage. If Tenzi runs on the same server or network as the sites it checks, the outage
that takes them down takes Tenzi down too, and nobody is alerted. So:

- **Host Tenzi apart from what it monitors.** For example, run Tenzi on Cloudflare and your sites elsewhere, or
  on a different provider or region.
- **Set a heartbeat.** An outside service expects a call from Tenzi every minute, and alerts you when the calls
  stop.

To set a heartbeat:

1. In Healthchecks.io, Better Stack (a heartbeat), Uptime Kuma (a push monitor) or a similar service, create a check
   that expects a call every minute, with a grace period of a few minutes. Copy its URL.
2. Go to **Settings** > **Paging settings**, and paste it under **Heartbeat** > **Heartbeat URL**.
3. Choose the **Method** the service expects: **GET** or **POST**.
4. Select **Save**, then **Call it now** to check it.

After every run of the every-minute job (monitor checks and alert retries), Tenzi calls the URL, with a 5-second
timeout. The URL is checked like a webhook's: `https://`, and no private or local addresses unless the server sets
`NUXT_WEBHOOKS_ALLOW_PRIVATE_NETWORK`. It's stored encrypted; the page shows only its host and whether the last call
was answered. A failed call is logged and shown there, but alerts nobody: the service at the other end does that.

## Notifications in the app

Alert channels are optional. When a monitor goes down or comes back up, Tenzi also notifies every admin and member
in the app, and as push notifications and email copies for people who turned those on. People who take monitor pages
are also paged on their own channels; see [Get paged](/use/paging). See
[Get notifications](/use/notifications). Reminders while a monitor stays down go to the alert channels only.

If a channel fails to send a down alert, admins get one notification for that outage, with the channel's name and the
error, however many retries follow. If a channel fails to send an urgent ticket page, admins get one notification an
hour for that channel, and one more if it gives up after 5 tries. Select it to open **Settings** > **Alert channels**.

## The public status page

Monitors marked **Show on the public status page** appear under **Services** on the public home. Each shows
**Operational**, **Degraded** or **Down**, its uptime over 90 days, and one bar a day. Hover over a bar for that day's
uptime and downtime. They come after **Current status** and the open issues.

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

When a monitor goes down or comes back, Tenzi records `monitor.down` or `monitor.up`. [Webhooks](/admin/webhooks)
can subscribe to them, so other tools can react too.

A **Signed webhook** alert channel receives a JSON body with `type` and `data`: `monitor.down`, `monitor.up`,
`monitor.reminder` or `monitor.test` for monitors, `ticket.urgent` for ticket pages (`data.urgency`, `data.raised`,
`data.ticket` at the channel's content level, `data.link`), and `alert.summary` for summaries.

## Plan limits on a hosted service

If a hosting service runs your workspace, your plan may limit how many monitors and alert channels you add, and how
often monitors check. Existing monitors keep running; ones set to check more often than the plan allows run at the
plan's interval. See [Run Tenzi as a hosted service](/guide/managed-mode).

## What's next

- [Set up paging](/admin/paging)
- [Get paged](/use/paging)
- [Work with tickets](/use/tickets)
- [Send events to other tools](/admin/webhooks)
- [Set up email](/admin/email)
- [Public issues](/use/public-issues)
