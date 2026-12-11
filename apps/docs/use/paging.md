# Get paged

This page shows people on the team how to get paged outside Tenzi for urgent tickets and outages: connecting
Telegram or ntfy, choosing what pages you, quiet hours, and acknowledging a page so the rest of the team knows you have
it.

A **notification** is what Tenzi sends for everything that happens: in the app, and as push or email if you turned
those on (see [Get notifications](/use/notifications)). A **page** is for the few things that need a person now. It
has a severity, **Urgent** or **Critical**, it repeats until someone acknowledges it, and if nobody does, it goes to
every admin.

## Before you begin

- You're on the team: an admin, a member or a viewer. Viewers get pages but can't acknowledge or resolve them.
- For Telegram, an admin has set up the Telegram bot. See [Set up paging](/admin/paging).
- For ntfy, you have the [ntfy app](https://ntfy.sh) on your phone.

## What pages you

| Source                                          | Severity                                                          |
| ----------------------------------------------- | ----------------------------------------------------------------- |
| A ticket opened as, or raised to, **Urgent**    | Urgent                                                            |
| A ticket opened as, or raised to, **Emergency** | Critical                                                          |
| A monitor going down                            | The monitor's **Severity**: Critical unless an admin chose Urgent |
| Someone selects **Page the team**               | What they chose                                                   |

There's one page per ticket or monitor at a time. Raising a ticket from Urgent to Emergency turns its page Critical and
tells everyone already paged "Now Critical", instead of paging twice.

A page resolves by itself when the ticket is resolved, closed or lowered to **Default**, or when the monitor is back
up. Everyone it reached gets a short "Resolved" message.

Urgent tickets that customers open page within the [limits for customers](/admin/monitoring#limits). A guest's urgent
ticket, or one past the limits, isn't paged: its ticket shows **Not paged** with **Page the team**, so someone decides.

## Connect Telegram

1. Open the user menu and select **Personal paging** (it opens **Account** > **Paging**).
2. Select **Connect Telegram**, then **Open @…** (the bot's name).
3. In Telegram, select **Start**. The bot answers "Connected to Tenzi as …", and **Account** > **Paging** shows
   the chat as **Connected**.
4. Select **Test** next to it to get a sample page.

The link works once, for 10 minutes. If it expired, select **Connect Telegram** again. Connecting another Telegram
account replaces the first one. Send `/stop` to the bot to disconnect, or select the bin next to the chat.

If you block the bot, Tenzi marks the chat **Disconnected** and tells you in the app. Connect it again to get pages
there.

## Add an ntfy topic

1. In the ntfy app, subscribe to a topic with a name that's hard to guess, such as `jane-pages-x7k2`. Anyone who knows
   an unprotected topic's name can read it.
2. In Tenzi, under **Account** > **Paging**, select **Add ntfy topic**.
3. Enter the **Topic URL**, such as `https://ntfy.sh/jane-pages-x7k2`, and an **Access token** if the topic is
   protected. Select **Send code**.
4. Enter the six digits that arrive in the ntfy app, and select **Confirm**.

The code works for 10 minutes; **Send a new code** sends another. Your admin may require topics on your own ntfy
server; the form says so.

Critical pages arrive at ntfy's highest priority, which can sound through Do Not Disturb on Android. Urgent pages
arrive at high priority.

## Browser and phone pushes

If you turned on **Push notifications on this device** (see [Get notifications](/use/notifications#push-notifications)),
or signed in to the phone app, pages reach them too. Under **Account** > **Paging**, choose what each takes:

| Option                            | Gets           |
| --------------------------------- | -------------- |
| **Off**                           | No pages       |
| **Critical only**                 | Critical pages |
| **Urgent and Critical** (default) | Both           |

A Critical page in the browser stays on screen until you act on it, and has **Acknowledge** and **Resolve** buttons.
Select **Test** to try each one.

Each Telegram chat and ntfy topic has the same choice, and a switch to turn it off without removing it.

## Choose what pages you

Under **Account** > **Paging**, in **What pages me**, choose:

| Setting           | Options                                                       | Default for admins   | Default for members          | Default for viewers          |
| ----------------- | ------------------------------------------------------------- | -------------------- | ---------------------------- | ---------------------------- |
| **Tickets**       | **Off**, **Emergency only**, **Urgent and Emergency**         | Urgent and Emergency | Emergency only               | Off                          |
| **Which tickets** | **Assigned to me**, **Assigned to me or unassigned**, **All** | All                  | Assigned to me or unassigned | Assigned to me or unassigned |
| **Monitors**      | **Off**, **Ones I follow**, **All**                           | All                  | Ones I follow                | Ones I follow                |
| **Content**       | **Minimal**, **Standard**                                     | Minimal              | Minimal                      | Minimal                      |
| **Quiet hours**   | A daily window and a time zone, with **Still send Critical**  | None                 | None                         | None                         |
| **On call**       | On or off                                                     | Off                  | Off                          | Off                          |

Select **Save**.

How a page finds people:

1. People who are **On call** get every page, whatever their other settings.
2. For a ticket: its assignee, if their **Tickets** setting takes this severity.
3. If neither of those, everyone whose **Tickets** and **Which tickets** settings take it.
4. For a monitor: its followers, and everyone who chose **All** monitors.
5. **Page the team** goes to everyone whose **Tickets** setting takes the severity, whatever **Which tickets** says.
6. If nobody else would get it, every admin does.

Each page reaches every channel of yours that takes its severity.

To follow a monitor, select it on **Monitoring**, then **Follow**.

### Content

Pages pass through Telegram, ntfy, and Google's or Apple's push services, which keep what they receive. So they say
as little as possible:

| Level                 | A ticket page contains                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Minimal** (default) | The severity, the ticket's reference and a link: "🚨 Critical: Emergency ticket 4F2A9KQZ"                                             |
| **Standard**          | Also the title, the reporter's display name, the first 300 characters of the description, and the reason given with **Page the team** |

Monitor pages say which monitor is down and the error, at both levels. Pages never contain email addresses, internal
notes, attachments or linked tasks. Your admin may keep everyone at **Minimal**.

### Quiet hours

Turn on **Quiet hours**, and choose **From**, **To** and your **Time zone**, such as 22:00 to 07:00 in
`Africa/Nairobi`. During them:

- Urgent pages wait, and arrive when quiet hours end, if nobody has acknowledged the page by then.
- Critical pages still arrive while **Still send Critical** is on (the default).
- Reminders that fall in quiet hours are skipped.
- If you're an admin, a Critical page escalated to you arrives even with **Still send Critical** off.

## Acknowledge a page

Acknowledging says "I have it". The first acknowledgement wins: reminders and the escalation stop, and everyone the page
reached gets "Acknowledged by Sam (Telegram)".

| Where        | How                                                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Telegram     | Select **Acknowledge** under the page                                                                                                                    |
| ntfy         | Select **Acknowledge** on the notification                                                                                                               |
| Browser push | Select **Acknowledge** on the notification                                                                                                               |
| Tenzi        | Select **Acknowledge** in the alert on [**Home**](/use/home#acknowledge-a-page), in the banner on the ticket or monitor, or on **Paging** in the sidebar |

The same places offer:

- **Resolve**: ends the page now, and tells the others. The ticket itself stays as it is.
- **Not urgent** (tickets, in Telegram and in Tenzi): lowers the ticket's urgency to **Default** and resolves the
  page.

In ntfy and browser push, the buttons use a link that works once, for 24 hours, and only for that page. Opening the
link in a browser shows what it does and a button to confirm. Your admin decides whether these links work without
signing in.

The phone app opens the ticket or monitor, where you acknowledge in the banner.

If nobody acknowledges a page within 10 minutes, it goes to every admin, on every channel they have. Until someone
acknowledges it, a Critical page repeats every 5 minutes and an Urgent one every 15. Your admin can change both.

## Page the team

When something needs people now and nothing paged them, page them yourself. Admins and members can.

1. On a ticket, select **Page the team** in the sidebar. On a monitor, select it on **Monitoring**, then **Page the
   team**.
2. Choose **Critical** (goes through quiet hours) or **Urgent** (waits for them).
3. Optionally, give a **Reason**.
4. Select **Page the team**.

The page doesn't come back to you unless you're the only one it would reach. If the ticket or monitor has a page open
already at that severity, Tenzi says so instead of paging twice.

## See pages and their timelines

While a page is open, its ticket or monitor shows a banner: the severity, how many people it reached, and whether
someone acknowledged it. Select **Timeline** to see:

- why it opened, or why it wasn't paged;
- every delivery: who, which channel, when, and whether it was sent, held for quiet hours, retried or failed, and why;
- reminders, the escalation, the acknowledgement and how it resolved.

**Paging**, under **Operations** in the sidebar, lists pages. Choose which:

| View                                    | Shows                                                                    |
| --------------------------------------- | ------------------------------------------------------------------------ |
| **Needs acknowledgement** (the default) | Open and held pages nobody has acknowledged, critical first, then newest |
| **Not resolved**                        | Held, open and acknowledged pages, newest first                          |
| **All, newest first**                   | Every page, including resolved ones                                      |

Each view shows 50 pages; select **Load more** for older ones. The sidebar's badge counts open pages nobody has
acknowledged; held and acknowledged pages don't count. If the list can't be loaded, Paging says so and offers **Try
again**; it never shows an error as "no pages".

Select **Timeline** on a page to open its timeline. The address changes to `/paging?page=…`, so you can share it, and
**Back** closes it. Pages and their timelines are kept 90 days after they resolve.

Where the links in a page's messages go:

| Message                                                      | Opens                                                                                                                  |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Telegram                                                     | The ticket or monitor (**Open** and your workspace's name). A **Timeline** button opens the page's timeline in Paging. |
| ntfy, browser push, the phone app                            | The ticket or monitor                                                                                                  |
| The daily summary                                            | **Paging**                                                                                                             |
| A notification in the app that a page couldn't reach someone | The page's timeline in Paging                                                                                          |

At the bottom of **Paging**, **Where alerts go** lists the alert channels, read-only: their names, types, which
tickets they take and whether the last delivery failed, not where they go. Admins change them under **Settings** >
**Alert channels**.

If a page can't reach you on a channel after every retry (1, 2, 5, 10 and 20 minutes later), you and the admins get a
notification in the app.

## Troubleshooting

| Problem                                   | What to do                                                                                                                                                                        |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Connect Telegram** is missing           | An admin hasn't set up the bot. See [Set up paging](/admin/paging).                                                                                                               |
| The bot says the link expired or was used | Select **Connect Telegram** again and open the new link within 10 minutes.                                                                                                        |
| A Telegram chat shows **Disconnected**    | You blocked the bot or deleted the chat. Select **Connect Telegram** again.                                                                                                       |
| The ntfy code doesn't arrive              | Check the topic URL and token, then **Send a new code**.                                                                                                                          |
| Pages don't arrive                        | Select **Test** on the channel. Check **What pages me**, quiet hours, and the channel's **Critical only** setting. The page's **Timeline** says why each delivery went or didn't. |

## What's next

- [Get notifications](/use/notifications)
- [Work with tickets](/use/tickets)
- [Set up paging](/admin/paging) (admins)
- [Monitor services and get alerts](/admin/monitoring)
