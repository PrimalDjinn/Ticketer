# Get notifications

This page explains how Tenzi tells you about new tickets, replies, mentions, assignments and outages: in the app,
as push notifications on your devices, and by email. It also shows how to turn each one on or off.

For urgent tickets and outages, people on the team can also be **paged** on Telegram, ntfy, and browser and phone
push: a page repeats until someone acknowledges it. See [Get paged](/use/paging).

## What you're notified about

| Event | Who is notified |
| --- | --- |
| New ticket | Admins |
| New **Urgent** or **Emergency** ticket, or a ticket raised to either | Admins and members |
| New support conversation | Admins |
| Reply or status change on a ticket | Its followers who can see it |
| Reply from the reporter, outside the team, on a ticket nobody is assigned to | Its followers, and every admin and member |
| Ticket assigned | The assignee |
| Mention | The person mentioned, if they can read the comment and their account isn't suspended |
| Reply in a conversation | The customer (team replies); the assignee, or every admin and member when nobody is assigned (customer messages) |
| Task assigned | The new assignee |
| Comment on a task, task moved, completed or reassigned | The task's followers |
| Task due tomorrow or today | The assignee, or the followers when nobody is assigned, unless they turned reminders off |
| Monitored service goes down or comes back up | Admins and members |
| An alert channel fails to send a down alert | Admins |
| An alert channel fails to send an urgent ticket page, or gives up after 5 tries | Admins, at most once an hour per channel |
| Someone selects **Page the team** | The people the page goes to, except who sent it |
| A page isn't acknowledged in time and goes to every admin | Admins |
| A page can't reach someone on one of their channels after every retry | That person and the admins, at most once an hour per channel |
| Your Telegram chat stops taking pages (bot blocked), or an admin unlinks your channel | You |
| Issue made public | Everyone with Tenzi open sees a message in the corner; the dashboards update by themselves |

People never get a notification about something they did themselves, and one reply notifies each person once.

For more, see [Roles and permissions](/reference/roles#notifications).

## In the app

Notifications always appear in the app:

- **Notifications** (the bell in the top bar of every page, or `G` then `N`) opens the list. The bell shows how many
  are unread, up to **99+**. The list shows the latest 50. Select one to open its page, or select **Mark all as
  read**.
- While Tenzi is open, a new notification also shows as a message in the corner, with **Open** when it links to a
  page. If the tab is in the background, it plays a sound.

## Push notifications

Push notifications reach your device even when every Tenzi tab is closed. They're set per browser, so turn them on
in each browser and on each device where you want them.

To turn them on, do one of the following:

- In **Notifications**, select **Turn on** under **Get notified when Tenzi is closed**.
- Open the user menu, select **Account**, and turn on **Push notifications on this device** under **Notifications**.

Then allow notifications when the browser asks.

How push notifications behave:

- Each one shows the notification's text. Selecting it opens the page it's about, in an existing Tenzi tab if there
  is one.
- Nothing pops up while a Tenzi tab is in front of you; the app shows the notification instead.
- A newer notification about the same page, such as another reply on the same ticket, replaces the older one on your
  device.
- If your device is offline, the push service keeps the notification for up to a day.
- If Tenzi's push key changes, for example after the admin changes `NUXT_APP_SECRET`, your browser subscribes again
  by itself the next time you open Tenzi, as long as notifications are still allowed.

To check that push works, select **Send a test** on the **Account** page. The test appears only when no Tenzi tab is
in front of you, so switch to another tab or app.

To turn push off for a browser, turn off **Push notifications on this device** on the **Account** page in that
browser. Signing out also turns push off for that browser, so the next person who uses it doesn't get your
notifications.

On iPhone and iPad, push notifications work only after you add Tenzi to the Home Screen and open it from there.

## On your phone, in the app

If you use Tenzi, the mobile app, your notifications also arrive on your phone as push notifications, even when the
app is closed.

1. Sign in to the app. See [Use the desktop and mobile apps](/use/apps).
2. Allow notifications when the phone asks.

Tap a push to open its page in the app. If you use the app with several servers, it switches to the right one first.

What a push shows depends on your workspace: the workspace's name and one line about what happened, such as
`Jane replied on “Printer jams”`, and, if your admin chose it, the first line of the reply. It never shows other
people's email addresses or anything you can't see in the app.

Pushes stop when you sign out of the app on that phone, or sign it out under **Account** > **Signed-in devices**.
**Send a test** on the **Account** page reaches your phones too.

On Android without Google Play services, install a UnifiedPush app such as [ntfy](https://ntfy.sh) and open Tenzi
again: pushes then come through it.

## Email copies

Tenzi can also email you a copy of each notification, with a link to the page. Copies are sent whether or not you
have Tenzi open.

- Email copies are on by default for people outside the team, and off by default for admins, members and viewers.
- To change it, open the user menu, select **Account**, and turn **Email me notifications** on or off.
- Tenzi sends at most one email per page every 10 minutes, so a busy thread doesn't fill your inbox.
- Each email has a link to turn the copies off.

Email copies need email to be set up on your deployment. If it isn't, the **Account** page says so and nothing is sent.
See [Set up email](/admin/email).

Guests, who have no account, can't turn on push notifications or email copies.

## Due-date reminders

People in the team get a reminder the day before a task assigned to them is due, and on the day if the due date was set
later. To turn these off, open the user menu, select **Account**, and turn off **Remind me about due tasks**. The page
shows the time reminders are sent. See [Set up due-date reminders](/admin/reminders).

## Troubleshooting

### The Turn on button is missing or the switch is greyed out

- **Blocked in this browser**: you, or the browser, blocked notifications for the site. Allow notifications for the
  site in the browser's site settings, then reload the page and turn push on again.
- **This browser doesn't support push notifications**: use another browser. On iPhone and iPad, add Tenzi to the
  Home Screen first.

### Push notifications don't arrive

1. On the **Account** page, select **Send a test**, then switch away from Tenzi.
2. If the result is **Nothing was delivered**, turn **Push notifications on this device** off and on again.
3. If the test arrives but real notifications don't, check that you follow the ticket or are the one being notified.
   See [What you're notified about](#what-you-re-notified-about).
4. Check the notification settings of your operating system, for example Focus or Do Not Disturb modes, and whether
   the browser may show notifications.

Admins can find push errors in the server log under the tag `[push]`.

### Email copies don't arrive

- Check that **Email me notifications** is on.
- If the **Account** page says email isn't set up, ask an admin to [set up email](/admin/email).
- Several notifications about the same page within 10 minutes produce one email.
- Check your spam folder.

## What's next

- [Get paged](/use/paging)
- [Work with tickets](/use/tickets)
- [Manage your account](/use/account)
- [Set up email](/admin/email)
- [Set up push notifications for the app](/admin/push-notifications) (admins)
- [Troubleshooting](/reference/troubleshooting#push-notifications-stopped-working-for-everyone)
