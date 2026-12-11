# Work with tickets

This page explains how to report a problem as a ticket, and how the team follows up: replies, internal notes,
assignment and status.

## Report a problem

Anyone can open a ticket, with or without an account.

1. Select **New ticket** on **Home** or **Tickets**, **New** > **Ticket** at the top of the sidebar, or **New ticket** in
   the command palette (`Ctrl+K` or `Cmd+K`), or open `/tickets/new`. People outside the team select **Report an issue**. Visitors who aren't signed in can select **Report an
   issue** on the public help page at `/`. The whole card is a link; you can also focus it with Tab and press Enter.
2. Enter a **Title** (up to 140 characters) and a **Description** (up to 10,000 characters).
3. Optional: add **Screenshots and documents**, up to 10 files of 32 MB each.
4. Choose the **Urgency**:
   - **Normal**: handled in order.
   - **Urgent**: blocking your work.
   - **Emergency**: something is down for everyone.
5. Select **Open ticket**.

If you aren't signed in, Tenzi creates a guest session for you and shows a confirmation with the ticket reference.
If you register later in the same browser, the ticket moves to your account.

Admins are notified of every new ticket. A ticket opened as **Urgent** or **Emergency** notifies every admin and
member, and so does raising an existing ticket to either. You follow your own tickets automatically.

Urgent and Emergency tickets can also page the team outside Tenzi, on the alert channels an admin chose: a Slack or
Telegram group, a phone through ntfy or SMS, and so on. Each ticket pages once per level: raising it from **Urgent** to
**Emergency** pages again, lowering it never does. Urgency chosen by the team always pages. Urgency chosen by people
outside the team is limited, so nobody can page the team at will: guests' tickets page only when an admin allows it,
and customers have a few pages an hour and a day. Past a limit, the ticket still reaches the team in the app. See
[Page the team for urgent tickets](/admin/monitoring#page-the-team-for-urgent-tickets).

People on the team can also be paged on their own Telegram, ntfy, browser and phone: an Urgent ticket pages as
**Urgent**, an Emergency as **Critical**, and the page repeats until someone acknowledges it. See
[Get paged](/use/paging).

## Pages on a ticket

For people on the team, a ticket with a page shows a banner under its description:

| Banner | Meaning | Buttons |
| --- | --- | --- |
| **Critical · paged 3 people · not acknowledged yet** | The page is out, and nobody has it yet. | **Acknowledge**, **Resolve**, **Not urgent**, **Timeline** |
| **Critical · acknowledged by Sam via Telegram** | Someone has it. | **Resolve**, **Not urgent**, **Timeline** |
| **Not paged: …** | A guest's urgent ticket, or a customer's past the limits: nobody was paged, so someone decides. | **Page the team**, **Not urgent**, **Timeline** |
| **Page resolved by …** | For an hour after the page ended. | **Timeline** |

- **Not urgent** lowers the ticket to **Default** and resolves its page.
- Resolving or closing the ticket, or lowering it to **Default**, resolves its page too.
- **Timeline** shows who was paged, where, and what happened since.

To page people yourself, select **Page the team** in the sidebar, choose **Critical** or **Urgent**, and optionally a
reason. Admins and members can. See [Page the team](/use/paging#page-the-team).

## Your queue

**Home** shows what needs you, for people on the team:

| Section | What's in it |
| --- | --- |
| **Needs you** | Unread @mentions, support chats assigned to you with unread messages, your overdue tasks, and open tickets assigned to you |
| **Up for grabs** | Open tickets and chats nobody has picked up, oldest first (admins and members) |
| **Waiting on others** | Your pending tickets, and your chats with nothing new |
| **Coming up** | Your other tasks, by due date |

The tiles at the top show open and pending tickets, unassigned and unread chats, and the median first reply; each is a
link. A banner appears when a [monitored service](/admin/monitoring) is down. On wide screens, **Needs you** and
**Waiting on others** sit on the left, **Up for grabs** and **Coming up** on the right. Press <kbd>J</kbd> and <kbd>K</kbd> to move
through the list and <kbd>Enter</kbd> to open an item.

## Find tickets

- People on the team see tickets under **Tickets**. The **Active** tab, shown first, lists open and pending
  tickets; resolved and closed ones are under their own tabs, out of the way. Filters narrow by assignee, visibility,
  label and dates. Tickets with the latest activity, such as a new reply or a status change, come first.
- People outside the team see **My tickets** and can switch to **Public issues**.

## Search from anywhere

Press `Ctrl+K` (or `Cmd+K` on a Mac), or select **Search…** at the top of the sidebar, to open the command palette. It
lists the pages you can open, every **Settings** section (admins) and every part of your **Account**, and actions such
as **New ticket**. They're found by name and by the words people often use for them: `slack` finds **Alert channels**,
`members` finds **People**, `telegram` finds **Personal paging**. Type at least two characters and it also searches
content:

| Who | Finds |
| --- | --- |
| Admins, members and viewers | **Tickets** (by reference, title, description or reporter, including a guest's label such as `Guest 4k9x2m`), **Tasks** (by reference such as `WEB-12`, number or title) and **Chats** (by customer name or email, subject or message text) |
| People outside the team | **My tickets** and **Public issues** (by reference, title or description) |

Each group shows up to five results. Tickets show their reference and a status badge, tasks their reference and
project, chats the customer and subject. Type an exact reference, such as `WEB-12` or a ticket's `#3Z5PD85W`,
to put that item first.

Use the arrow keys to move through the results, `Enter` to open one and `Esc` to close the palette.

Without the palette, press `G` and then a letter:

| Keys | Opens |
| --- | --- |
| `G` `H` | **Home** |
| `G` `C` | **Chats** (the team) |
| `G` `T` | **Tickets**, or **My tickets** |
| `G` `M` | **My tasks** (the team) |
| `G` `N` | **Notifications** |
| `G` `S` | **Settings** (admins) |

## Reply and mention people

Write in the box under **Activity** and select **Comment** (or **Reply**, for the team). Type `@` and pick someone by
name to mention them: Tenzi inserts their `@username` and they get a notification. Suspended people aren't offered.
You can attach files to a comment, and reply to a comment to start a thread.

Descriptions and comments can use Markdown, as on GitHub: `**bold**`, lists, `` `code` ``, code blocks, tables and
links. Links open in a new tab. HTML tags aren't shown. To show a screenshot, attach it.

Who can reply:

| Who | Can reply |
| --- | --- |
| Admins and members | On every ticket |
| Viewers | Nowhere; they read and follow |
| The person who opened the ticket | On their ticket |
| Other external accounts | On public tickets |
| Guests | On tickets they opened |

## Edit a comment

You can edit your own comments and internal notes while you can still reply on the ticket. Nobody can edit someone
else's comment, admins included.

1. Under the comment, select **Edit**.
2. Change the text. Press `Ctrl+Enter` (or `Cmd+Enter`) or select **Save** to save it; press `Esc` or select
   **Cancel** to stop without saving.

An edited comment shows **(edited)** next to its time; point at it to see when it was last edited. Everyone who can see
the comment sees the new text straight away, and an internal note stays internal. Editing changes the text only: files
stay as they are, and nobody is notified again, even if you add an `@mention`. A comment must keep some text unless it
has files; to remove it, delete it instead.

## Write an internal note or a reply

For admins and members, the comment box has two choices: **Reply** and **Internal note**. It starts on **Reply**.

- To answer the person who reported the ticket, type your reply and select **Reply**. The box says who will see it: the
  reporter and anyone following, or everyone when the issue is public.
- To write a note only the team sees, select **Internal note**, then **Add note**. The box turns amber, the same colour
  as notes in the thread. People outside the team never receive notes: not in the page, not in notifications, and not
  as files. Replies inside a note's thread are internal too, and only people on the team can be mentioned in a note.

The box stays on your last choice after you post, and on other tickets and support chats too, until you change it.

### Post a comment to the conversation and tasks too

When a ticket was opened from a support conversation, or has tasks, the comment box shows **Also post to** with a box
for each:

| Box | What it does |
| --- | --- |
| **Conversation with** *name* | Posts your comment in the support conversation. A reply is a reply the customer sees; an internal note stays an internal note. |
| **Task** *WEB-12* (or **Tasks** …) | Posts your comment on each task made from the ticket. An internal note is marked **Internal** on the task and never sent to GitHub. |

Both boxes start ticked. Untick one to keep a comment on the ticket only; Tenzi remembers your choice for the next
comment. The comment's files go along. Task followers who weren't already notified about the ticket comment are
notified. Replies to a comment stay on the ticket.

Comments can come the other way too: a comment on a task can be posted to the ticket, as an internal note unless the
person writing it chooses **as a reply**. Such a comment shows **from task** *WEB-12* next to the author's name,
linking to the task comment. Only the team sees this label; to the reporter, a reply from a task looks like any other
team reply. See [Post a task comment to the ticket](/use/projects#post-a-task-comment-to-the-ticket).

## Follow a ticket

Select **Follow** on the ticket to get notifications about replies and changes; select **Unfollow** to stop. You follow
a ticket automatically when you open it, reply to it, or are assigned to it.

## Assign a ticket

Admins and members can assign a ticket to any admin or member.

- On the ticket, choose a person under **Assignee**, or select **Assign to me**.
- In the ticket list, open a ticket's actions menu and select **Assign to me**, or **Assign to** and a person. To
  remove the assignee, select **Unassign** (under **Assign to** when someone else has the ticket).

The assignee is notified and starts following the ticket.

### Hand a ticket to an agent

If an admin has added an agent, an app that works on tickets, it appears under **Assignee** marked with a robot, and
you can @mention it in a comment or internal note. It then works on the ticket: its progress shows in a card in the
sidebar, with its name and **Working**, **Needs an answer** or **Done**. Its questions and answers appear as internal
notes from the app. Answer a question with a comment; the agent receives it.

To end its work, select **Stop** on the card.

## Change the status

Tickets have four statuses: **Open**, **Pending**, **Resolved** and **Closed**. Admins and members change the status
under **Status** on the ticket, or with **Mark …** in the ticket list's actions menu. Followers are notified.

Tenzi also changes the status for you when someone replies (internal notes don't count):

| When | Status becomes |
| --- | --- |
| An admin or member replies to an **Open** ticket | **Pending** |
| Someone outside the team replies to a **Pending**, **Resolved** or **Closed** ticket | **Open** |
| The person who opened the ticket replies to a **Resolved** or **Closed** ticket | **Open** |

**Open** means the ticket needs the team; **Pending** means the team is waiting for an answer. If nobody is assigned to
the ticket, a reply from the person who opened it also notifies every admin and member, so it isn't missed. On a public
issue, replies from other people outside the team notify only its followers.

## Hand a ticket to a project

Admins and members can create a task from a ticket:

1. On the ticket, under **Tasks**, select **Create task in…**. In the **Tickets** list, use the folder button at the
   end of the ticket's row instead.
2. Choose a project.
3. If the ticket has replies or internal notes, choose what comes along, then select **Create task**:

   | Option | What it does |
   | --- | --- |
   | **Copy … replies as comments** | Copies the ticket's replies to the task as comments, with their authors, times, threads and files. |
   | **Include … internal notes** | Copies internal notes too. They're marked **Internal** on the task. |

   Both start ticked. Copied comments are never sent to GitHub, even when the project shares comments with GitHub.

Once a ticket has a task, its button turns green: **Create another task in…** on the ticket, and a green folder with
links to the ticket's tasks in the ticket list. Creating another task from it asks you to confirm first, in the same
window, so the same work doesn't land on a board twice by accident.

The task gets the ticket's title and description, followed by a line `— From support ticket #` and the ticket's short
reference, the one shown in the ticket's header. Its priority follows the ticket's urgency: **Emergency** becomes
**Urgent**, **Urgent** becomes **High**, and **Normal** becomes **No priority**. The ticket lists its tasks and their
status under **Tasks**, and each task links back to the ticket under **Support**.

When a task made from a ticket is completed, Tenzi offers to resolve the ticket and close its conversation. See
[Close the support side when a task is done](/use/projects#close-the-support-side-when-a-task-is-done).

## Label a ticket

Labels sort tickets by topic, such as *billing* or *bug*. They're the same labels projects use for tasks, and only the
team sees them.

- On the ticket, choose labels under **Labels**. Type a new name and select it to create a label.
- Under **Tickets**, filter by a label to see only those tickets.
- An admin can make [automations](/admin/automations) act on labels, or add them.

Admins and members can change a ticket's labels; viewers see them.

## Use AI on a ticket

If an admin has [turned on AI](/admin/ai), the team sees an **AI** card on tickets:

- **Suggestions**: labels and urgency AI proposes for a new ticket. Select **Accept** to apply one, as you, or
  **Dismiss**. If AI applied them itself, the card says so, and history shows **AI**.
- **Possible spam**: AI thinks the ticket is spam. Tenzi doesn't act on it; select **Not spam** to clear it.
- **Summarise**: a short summary of where the ticket stands, including internal notes. It's kept until the ticket
  changes; select **Update summary** after that.

In the reply box, admins and members get an **AI** menu: **Draft a reply** (or **Draft a note** while writing an
internal note), then **Improve**, **Shorter**, **Friendlier**, **More formal** or **Fix spelling** for what you've
written. AI fills the box; nothing is sent until you post it. A draft for a reply never uses internal notes.

## Duplicates

If an admin has turned on duplicate detection in [AI](/admin/ai#set-up-triage), a ticket that looks like the same
problem as another shows it at the top:

- **The team** sees **Possible duplicate** with **Link as duplicate** and **Dismiss**, or, once linked, **Same problem
  as another ticket**.
- **The person who reported it** sees **Same problem as another ticket** only when they can see that ticket. They
  follow it automatically, so they hear about changes there. If theirs is different, they select **This is a
  different problem**, and the team is asked to look at it.

The original ticket lists **Possible duplicates** at the bottom, showing each person only the tickets they can see.

## Links and apps

The team sees a **Links** card on each ticket: links to things elsewhere, such as a pull request or an error report,
added by apps or by people. Admins and members can add one with **Add**, and remove one with the **×** next to it.

If an admin has added apps that work with tickets, their panels appear in the sidebar, and their actions in the
**Apps** menu above them. See [Install and manage apps](/admin/apps).

## Delete a ticket or comment

Admins can delete a ticket with **Delete ticket**. This removes its comments and files for good.

You can delete your own comments; admins can delete any comment.

1. Under the comment, select **Delete**.
2. In **Delete this comment?**, select **Delete comment**. Select **Keep it** to change your mind.

The comment's text and files are removed for good. If the comment has replies, the replies stay: the comment is shown
as **This comment was removed.** (or **This reply was removed.**) so the thread still makes sense. When the last reply
under a removed comment is deleted, the removed comment goes too.

## What's next

- [Publish an issue](/use/public-issues)
- [Answer chats](/use/support-inbox)
- [Roles and permissions](/reference/roles)
