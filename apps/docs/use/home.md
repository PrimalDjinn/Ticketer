# Find what needs you

This page explains **Home** for people on the team: what it shows, in what order, what counts as needing you, and how
to take an unassigned chat or ticket and acknowledge a page without leaving it. People outside the team have a Home of
their own, with their tickets and chats; see [Work with tickets](/use/tickets).

## Before you begin

- You're on the team: an admin, a member or a viewer. Viewers see Home read-only: no **Take** and no **Acknowledge**.

## What's on Home

Home shows, from the top:

1. **Today's date**, and three numbers, each a link: open tickets, unassigned chats and unassigned tickets.
2. **A page alert**, when a page is waiting for someone to acknowledge it, or a [monitored service](/admin/monitoring)
   is down.
3. **Needs you** (**For you** for viewers), beside **Unassigned chats** and **Unassigned tickets**.
4. **Setup**, for admins, while it isn't done. See [Finish setting up](#finish-setting-up).
5. **Coming up this week**, beside **Waiting on others**, which starts closed. Select its title to open it.

Each list shows its total, even when it lists fewer: lists show 25 items at most. **All unassigned chats**, **All
unassigned tickets**, **My tasks** and **Pending tickets** open the full lists.

On a phone, each list shows its first 3 items; select **Show all** for the rest. **Unassigned chats** comes right
after **Needs you**.

Home updates by itself as things change, and checks for down services every minute while it's open.

## What counts as needing you

**Needs you** lists one row per ticket, chat or task:

| Item    | It needs you when                                                                                          | It leaves when                              |
| ------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Chat    | It's assigned to you, open, and the customer wrote last. Reading it, or an internal note, isn't an answer. | You or a teammate reply, or it's closed     |
| Ticket  | It's assigned to you and **Open**, including a ticket reopened by hand.                                    | It's no longer **Open** or assigned to you  |
| Task    | It's assigned to you, not done, and due today or overdue                                                   | It's done, or its due date moves past today |
| Mention | Someone @mentioned you and you haven't read the notification                                               | You read it                                 |

A mention about a ticket, chat or task shown in a Home list or its kind filter marks that row with **mentioned you**.
If the item falls outside those lists, the mention gets its own row. Several mentions about the same other item make one row. Open the row or select **Dismiss mentions**
to mark its mentions as read. If the item was deleted, you can still dismiss the mention.

The order:

1. **Emergency** tickets, then **Urgent** tickets. Urgency shows as a flame with the word.
2. Everything else, longest waiting first: a chat since the customer's first unanswered message, a ticket since the
   latest recorded ticket activity (or since it opened), a task since its due date, a mention since it was made.

A task's due date is shown in its row (**Overdue since** and the date, **Due today**). It's a separate signal from a
ticket's urgency. Tasks without a due date aren't on Home; find them under **My tasks**.

Select **Chats**, **Tickets**, **Tasks** or **Mentions** next to the title to see one kind. The count beside each is
its total. Each kind shows its own first 25 rows. Use the full-list link for chats, tickets or tasks,
or **More mentions** and **Previous mentions** to browse mentions.

## The other lists

| List                    | What's in it                                                        | Order                                        |
| ----------------------- | ------------------------------------------------------------------- | -------------------------------------------- |
| **Unassigned chats**    | Open chats nobody is assigned to                                    | Oldest first                                 |
| **Unassigned tickets**  | **Open** tickets nobody is assigned to                              | **Emergency**, **Urgent**, then oldest first |
| **Coming up this week** | Your tasks due in the next 7 days, after today                      | By due date                                  |
| **Waiting on others**   | Your **Pending** tickets and open chats where the team replied last | Longest waiting first                        |

Today follows your time zone in **Account** > **Profile**, or your device's zone when you follow the browser (including the desktop and mobile apps).
Until your browser supplies its zone, Home uses UTC. Due dates remain calendar dates; they don't shift at daylight saving changes.

## Take a chat or ticket

Admins and members see **Take** on each row of **Unassigned chats** and **Unassigned tickets**.

1. Select **Take**. The chat or ticket is assigned to you, and opens.

You follow a ticket you take, as when you assign yourself. If someone else took it a moment before you, Home says who,
for example "Sam took it first", and refreshes; nothing changes. A chat or ticket that was closed in the meantime
can't be taken either.

With the keyboard, move to a row and press <kbd>A</kbd>.

## Acknowledge a page

When a page is waiting, the alert at the top of Home shows the first one: critical pages first, then the ones that
have a personal channel delivery (sent, pending, held, then failed), then the oldest. It shows the known delivery
status, how long ago it opened and how many other pages wait. In-app notifications are separate from channel delivery. Services that are down without a page of their own are listed after it.

1. Select **Acknowledge**. The rest of the team sees that you have it, as from [any other place](/use/paging#acknowledge-a-page).

**Timeline** opens the page's timeline on **Paging**; with more than one page waiting, **Open Paging** opens the list.
Viewers see the alert without **Acknowledge**.

## Finish setting up

Admins see setup while email isn't set up or nobody else is on the team yet:

| Step                           | Needed                                                        | Where                                |
| ------------------------------ | ------------------------------------------------------------- | ------------------------------------ |
| **Set up email**               | Yes                                                           | **Settings** > **Email**             |
| **Invite your team**           | Yes: another active teammate, or an unexpired team invitation | **People**                           |
| **Turn on two-factor sign-in** | Optional                                                      | **Account** > **Two-factor sign-in** |
| **Create a project**           | Optional                                                      | **Projects**                         |
| **Add a monitor**              | Optional                                                      | **Monitoring**                       |

On a new workspace with nothing to do yet, setup comes first, as a checklist. Once there's work, it's one line below
the lists, with the next step. Select **Hide** to hide it; it stays hidden for you on this browser. **Show setup**, at
the bottom of Home, brings it back. It disappears when the needed steps are done.

## When Home can't load

If Home can't load your work, it says **Couldn't load your work** with **Try again**, never "Nothing is waiting on
you". If a later refresh fails, Home keeps what it showed and says **This may be out of date**. If your account or access changes, Home clears the previous queue.

## Keyboard

| Keys                                            | Does                                  |
| ----------------------------------------------- | ------------------------------------- |
| <kbd>J</kbd> / <kbd>K</kbd> (or the arrow keys) | Move through the rows                 |
| <kbd>Enter</kbd>                                | Open the row                          |
| <kbd>A</kbd>                                    | **Take** the row (admins and members) |

## What's next

- [Answer chats](/use/support-inbox)
- [Work with tickets](/use/tickets)
- [Get paged](/use/paging)
- [Plan work in projects](/use/projects)
