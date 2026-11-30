# RFC 0003: Uptime monitoring, status and paging

| | |
| --- | --- |
| Status | Phases 1 to 3 implemented (#32), plus WhatsApp and reminders from phase 4 |
| Date | 2026-11-30 |
| Scope | Checking whether services are up, showing it on the public status page, keeping the history affordable, and paging people when something goes down |

## Summary

Ticketer already has a public home with a status banner and the latest public issues. This adds what
[Uptime Kuma](https://github.com/louislam/uptime-kuma) does, inside Ticketer:

- **Monitors.** An admin adds services to check: an address, a method, the answer that counts as up, and how often.
- **Checks.** The every-minute cron that already delivers webhooks runs the checks that are due, on Node and on
  Workers.
- **History.**
  - Each check is kept for a few days.
  - Hourly and daily summaries are kept for good, so a year of history costs a few hundred rows per service.
  - Raw checks past their retention can be archived to file storage first.
- **Status page.**
  - Services show on the public home with their current state and a 90-day bar.
  - They go below the incident cards when there's an open incident, and above them otherwise.
- **Paging.** When a monitor goes down or comes back, Ticketer tells the people on call by any of these:
  - email;
  - WhatsApp;
  - Slack, Discord, Telegram or ntfy;
  - a signed webhook to anything else.

## Decisions

Agreed 30 November 2026:

- Checks run at most once a minute, on the existing cron. No Durable Object alarms.
- Monitoring is its own page in the sidebar. The team can see it; admins add and change monitors.
- **Alert channels**, configured by admins with their own keys:
  - built in: Slack, Mattermost, Discord, Teams, Telegram, ntfy, email, WhatsApp (Meta), Twilio (WhatsApp or SMS), a
    signed webhook, and a fully custom HTTP request with placeholders;
  - **Apprise**, for everything else. It's an existing self-hosted notifier, so we don't maintain those integrations.
    Vendor SDKs were ruled out because they're Node-only and wouldn't run on Workers.
- **Rollups are recomputed hourly** from raw checks, rather than updated on every check, to keep writes down.
  Archiving raw checks to file storage is still to do.
- **Write-ahead logging for SQLite on Node.** Testing showed the default rollback journal stalled the server on every
  write under disk load. Node now turns on WAL for local SQLite files.

## Design

### Monitors

`monitors` table, managed in a new **Monitoring** area (team: view; admins: add and change).

| Field | Notes |
| --- | --- |
| Name, group | Shown on the status page ("API", "Website"); group orders them |
| Type | `http` first. `keyword` (the body contains or lacks a word) and `json` (a value at a path) next. `tcp` later: Node has `net`, Workers have `connect()`. |
| URL, method | `GET` or `HEAD`; optional headers, for example an auth token (stored encrypted) |
| Up when | Status in a range (default 200–399), within a timeout (default 10 s), optionally matching the keyword |
| Interval | 1, 2, 5, 10 or 30 minutes, or 1 hour |
| Confirm after | Failed checks in a row before it counts as down (default 2), so one blip doesn't page anyone |
| Public | Shown on the status page or not; a display name can hide internal host names |
| Paging | Which channels and people to notify |

Addresses get the same checks as webhooks: no private or local addresses unless `NUXT_WEBHOOKS_ALLOW_PRIVATE_NETWORK`
is set, and no redirects to them.

### Checks

- Every minute, the job picks the monitors that are due, ordered by how overdue they are, and checks them in parallel
  with a cap.
  - On Workers, fetches from one run count toward the subrequest limit (1,000 on the Paid plan), so the cap is set
    well under it.
  - A bigger setup can spread checks over the minute.
- Each check records `ok`, the status code, the response time and a short error. It runs `fetch` with an abort signal
  and `redirect: 'manual'` (redirects are followed by hand, up to 5, with the same address checks).
- **State changes** (up to down, down to up) are what matter:
  - They open or close an `outage` row, with its start, end and the first error.
  - They send pages.
  - They emit `monitor.down` and `monitor.up` events into the event log, so webhooks, automations and apps see them
    like anything else.
- A monitor's own failures never page more than once per outage. An optional reminder repeats every N minutes while
  it's still down.

On Cloudflare, checks run from Cloudflare's network, close to where people are. On Node, they run from the server,
which can also reach internal services if allowed.

### Storage and archiving

Raw checks are the bulk. At one check a minute:

| Monitors | Checks a day | Rows kept for 7 days | Approximate size |
| --- | --- | --- | --- |
| 10 | 14,400 | about 100,000 | about 8 MB |
| 50 | 72,000 | about 500,000 | about 40 MB |

D1 allows 10 GB per database. Its writes are the real cost: 72,000 a day fits the Paid plan easily, but would exceed
the Free plan's 100,000 rows written a day when combined with normal use at that size.

So history is kept at three levels:

| Table | One row per | Kept | Used for |
| --- | --- | --- | --- |
| `monitor_checks` | check | 7 days (setting: 1 to 30) | Response-time chart, the last day's detail |
| `monitor_hourly` | monitor and hour | 90 days | 24-hour and 7-day views |
| `monitor_daily` | monitor and day | Forever (about 365 rows a year per monitor) | 90-day bars, monthly and yearly uptime |
| `monitor_outages` | outage | Forever | Incident history, "down for 14 minutes" |

- The every-minute job rolls finished hours into `monitor_hourly`.
- The daily job rolls days into `monitor_daily`, then deletes expired raw rows in batches.
- **Archiving (optional).** Before deleting, the daily job can write each monitor's expired checks to file storage (R2
  on Cloudflare, the uploads volume on Node) as gzip-compressed JSON lines, one file per monitor per day. Admins can
  download them from the monitor's page.
- Uptime percentages come from the rollups, never from scanning raw rows, so the status page stays fast as history
  grows.

To save writes, an option keeps raw rows only for failed checks and for one successful check every 10 minutes. The
rollups still count every check.

### Status page

On the public home (`components/home/Public.vue`):

- **With an open public incident:** the incident cards first, then **Services**.
- **Without one:** **Services** first, then the recent issues.
- Each service shows its current state (**Operational**, **Degraded**, **Down**), its uptime over 90 days, and a bar
  of 90 days. Each day is coloured by its uptime, and shows the day's outages on hover.
- **Degraded** means up but slower than a threshold the admin sets, or failing some checks without being confirmed
  down.
- The overall banner reflects both the incidents and the services.
- Only public monitors appear, under their display names. Addresses, errors and response bodies never do.
- **Optional, off by default:** a public monitor going down opens a public incident ticket automatically ("API is
  down"), and closes it with a note when it recovers. This uses the existing tickets and automations.

### Paging

`notification_channels`, set up by admins and tested with **Send test**:

| Channel | Needs | Notes |
| --- | --- | --- |
| Email | Addresses | Uses Ticketer's email setup |
| Webhook | URL | Signed like other webhooks; the receiving end can do anything |
| Slack, Discord, Microsoft Teams | Incoming-webhook URL | Formatted for each |
| Telegram | Bot token, chat ID | |
| ntfy | Topic URL, optional token | Phone push with no account, self-hostable |
| WhatsApp | Meta WhatsApp Cloud API: phone number ID, access token, recipient numbers, an approved template | Meta requires a business account and a pre-approved message template for messages that start a conversation. Twilio's WhatsApp API is the alternative. |

- Each monitor picks its channels.
- A page says what's down, since when, the error, and a link to the monitor. The recovery page says for how long it
  was down.
- Pages are queued and retried like webhook deliveries, so a slow channel doesn't hold up checks.
- **Later:** on-call schedules and escalation (if nobody acknowledges in 10 minutes, page the next person).
  Acknowledging from the page link stops the reminders.

## Phases

| Phase | Ships |
| --- | --- |
| 1 | Monitors (HTTP and keyword), checks on the cron, raw and rolled-up history, retention, the Monitoring area for the team |
| 2 | Services on the public status page, with the placement rule and 90-day bars |
| 3 | Paging: email, webhook, Slack, Discord, Teams, Telegram, ntfy; `monitor.down` and `monitor.up` events |
| 4 | WhatsApp, archiving to file storage, automatic public incidents, reminders |
| 5 | TCP and JSON checks, on-call schedules and escalation |

## Open questions

1. **WhatsApp:** Meta's Cloud API (free sending allowance; needs a business account and an approved template), or
   Twilio (simpler to set up, paid per message)?
2. **Fastest interval:** 1 minute (the cron's limit), or should Workers check every 30 seconds through a Durable Object
   alarm?
3. **Monitoring area:** its own page in the sidebar, or a tab under **Settings**? People on the team look at it
   during an outage, so a page seems right.
