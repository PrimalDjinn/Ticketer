# Roles and permissions

This page lists what each role can do in Tenzi. Admins change roles on **People**; see
[Invite people and manage roles](/admin/invite-people).

## Roles

| Role | On the team | Description |
| --- | --- | --- |
| Admin | Yes | Manages people, settings and integrations, and does everything a member can. |
| Member | Yes | Works on projects, tasks, tickets and support chats. |
| Viewer | Yes | Reads everything the team sees, changes nothing. |
| External | No | A customer, partner or anyone else outside the team. |
| Guest | No | Someone without an account who opened a ticket or a chat. Tenzi gives them a guest session; registering turns it into an account and keeps their history. |

Visitors without any session can read public issues, open a ticket and start a chat; doing either gives them a guest
session.

A role change applies immediately, without the person signing out.

## Tickets

| Action | Admin | Member | Viewer | External | Guest |
| --- | --- | --- | --- | --- | --- |
| Open a ticket | Yes | Yes | Yes | Yes | Yes |
| See tickets | All | All | All | Own and public | Own and public |
| Reply | All | All | No | Own and public | Own |
| Follow | Yes | Yes | Yes | Own and public | Own |
| Read internal notes | Yes | Yes | Yes | No | No |
| Write internal notes | Yes | Yes | No | No | No |
| Change status, assignee, title | Yes | Yes | No | No | No |
| **Take** an unassigned ticket on **Home** | Yes | Yes | No | No | No |
| Make public or private, or open as public | Yes | Yes | No | No | No |
| Be assigned | Yes | Yes | No | No | No |
| Create a task from a ticket | Yes | Yes | No | No | No |
| Post a ticket comment to its conversation and tasks too | Yes | Yes | No | No | No |
| Post a task comment to its ticket (and, as a reply, its conversation) | Yes | Yes | No | No | No |
| Edit own comment | Yes | Yes | No | Own and public | Own |
| Edit someone else's comment | No | No | No | No | No |
| Delete own comment | Yes | Yes | Yes | Yes | Yes |
| Delete any comment | Yes | No | No | No | No |
| Delete a ticket | Yes | No | No | No | No |

People outside the team never receive internal notes, other people's user IDs, or tasks linked to a ticket, including
which task a reply was posted from.

## Support chats

| Action | Admin | Member | Viewer | External | Guest |
| --- | --- | --- | --- | --- | --- |
| Start a support chat | No | No | No | Yes | Yes |
| See conversations | All | All | All | Own | Own |
| Reply | Yes | Yes | No | Own | Own |
| Write internal notes | Yes | Yes | No | No | No |
| Assign, close, reopen, create a ticket | Yes | Yes | No | No | No |
| **Take** an unassigned chat on **Home** | Yes | Yes | No | No | No |
| Be assigned | Yes | Yes | No | No | No |
| Direct messages with teammates | Yes | Yes | Yes | No | No |

## Projects and tasks

| Action | Admin | Member | Viewer | External | Guest |
| --- | --- | --- | --- | --- | --- |
| See projects, tasks and **My tasks** | Yes | Yes | Yes | No | No |
| Create and edit tasks, comment on tasks | Yes | Yes | No | No | No |
| Edit own task comment | Yes | Yes | No | No | No |
| Delete own task comment | Yes | Yes | Yes | No | No |
| Delete any task comment | Yes | No | No | No | No |
| Create projects; edit workflow, fields and labels | Yes | Yes | No | No | No |
| Archive a project | Yes | Yes | No | No | No |
| Delete a project | Yes | No | No | No | No |

## Administration

| Action | Admin | Member | Viewer | External | Guest |
| --- | --- | --- | --- | --- | --- |
| **People**: list people, see when they were last active, change roles | Yes | No | No | No | No |
| **People**: change someone's display name, send them a password reset link | Yes | No | No | No | No |
| **People**: suspend and reactivate accounts (not your own, not the last admin) | Yes | No | No | No | No |
| **People**: map GitHub accounts for assignee sync | Yes | No | No | No | No |
| **People**: see who uses two-factor sign-in, reset someone's (not your own) | Yes | No | No | No | No |
| Require two-factor sign-in for the team (**Settings** > **Sign-in**) | Yes | No | No | No | No |
| Invite people, manage invitations | Yes | No | No | No | No |
| Change **Who can sign up** | Yes | No | No | No | No |
| **Settings**: email, sign-in, push notifications, integrations, webhooks, API | Yes | No | No | No | No |
| Revoke anyone's access token | Yes | No | No | No | No |
| See and export the **Audit log** | Yes | No | No | No | No |
| Export and download all the workspace's data (**Settings** > **Export data**) | Yes | No | No | No | No |
| Add, install, turn off and uninstall apps | Yes | No | No | No | No |
| Add, change and turn off automations | Yes | No | No | No | No |
| Set up and turn on AI | Yes | No | No | No | No |
| See monitors and alert channels (members and viewers: names, types and whether they work, not where they go) | Yes | Yes | Yes | No | No |
| Add and change monitors and alert channels | Yes | No | No | No | No |
| Choose which urgent tickets page alert channels, the paging limits and the heartbeat (**Settings** > **Paging settings**) | Yes | No | No | No | No |
| Set up the Telegram bot, reminders, escalation and personal channel rules; see and unlink people's channels (**Settings** > **Paging settings**) | Yes | No | No | No | No |
| See pages and their timelines (**Paging**, the alert on **Home**, banners on tickets and monitors) | Yes | Yes | Yes | No | No |
| Acknowledge, resolve, or mark a page not urgent (in Tenzi, including **Home**, Telegram, or a signed link) | Yes | Yes | No | No | No |
| **Page the team** about a ticket or monitor | Yes | Yes | No | No | No |
| Follow a monitor | Yes | Yes | Yes | No | No |
| See AI suggestions and summaries on tickets | Yes | Yes | Yes | No | No |
| Accept AI suggestions, summarise, use AI writing help | Yes | Yes | Summarise only | No | No |
| Assign or @mention an agent, and stop its work | Yes | Yes | No | No | No |
| See an agent's progress on tickets and tasks | Yes | Yes | Yes | No | No |

## Your account

| Action | Admin | Member | Viewer | External | Guest |
| --- | --- | --- | --- | --- | --- |
| Change own picture, display name, username and time zone (**Account** page) | Yes | Yes | Yes | Yes | No |
| Change own email (**Account** page, confirmed by link) | Yes | Yes | Yes | Yes, if the account has a password | No |
| Change own password (**Account** page) | Yes | Yes | Yes | Yes, if the account has a password | No |
| See signed-in devices and sign them out (**Account** page) | Yes | Yes | Yes | Yes | No |
| Turn on two-factor sign-in: authenticator app, passkeys, recovery codes (**Account** page) | Yes, if the account has a password | Yes, if the account has a password | Yes, if the account has a password | Yes, if the account has a password | No |
| Sign in with a passkey alone | Yes | Yes, unless single sign-on is required | Yes, unless single sign-on is required | Yes, unless single sign-on is required | No |
| Delete own account (**Account** page) | Yes, unless the last admin | Yes | Yes | Yes | No |
| Push notifications and email copies (**Account** page) | Yes | Yes | Yes | Yes | No |
| Connect Telegram or ntfy and choose what pages you (**Account** > **Paging**) | Yes | Yes | Yes (pages without buttons) | No | No |
| Create access tokens for the API (**Account** page) | Yes | Yes | Yes | No | No |
| Connect an AI assistant by signing in | Yes | Yes | Yes | No | No |
| Sign in to the desktop and mobile app (Tenzi) | Yes | Yes | Yes | Yes | No |
| Delete other people's accounts (**People**) | Yes | No | No | No | No |

See [Manage your account](/use/account) and [Delete accounts and personal data](/admin/delete-accounts).

A suspended account keeps its role but can do nothing: it can't sign in, its access tokens are refused, and it can't
be assigned work or @mentioned. See [Manage people's accounts](/admin/members#suspend-an-account).

People see each other's profile pictures only where they already see each other's names. People outside the team never
receive anyone else's email address.

An access token acts as its owner, within its scopes: it can never do more than the owner's role allows. A viewer's
token reads only. See [Use the API](/integrate/api).

The desktop and mobile app's sign-in acts as its owner with exactly the access they have in the browser, and works only
in the app: the API refuses it. See [Use the desktop and mobile apps](/use/apps).

## Notifications

Notifications appear in the app, and as push notifications and email copies for people who turned those on. Email
copies are on by default for external accounts and off for the team. See [Get notifications](/use/notifications).

| Event | Who is notified |
| --- | --- |
| New ticket | Admins |
| New **Urgent** or **Emergency** ticket, or a ticket raised to either | Admins and members |
| New support conversation | Admins |
| Reply or status change on a ticket | Its followers who can see it |
| Reply from the reporter, outside the team, on a ticket nobody is assigned to | Its followers, and every admin and member |
| Ticket assigned | The assignee |
| Mention | The person mentioned, if they can read the comment |
| Reply in a conversation | The customer (team replies); the assignee, or every admin and member when nobody is assigned (customer messages) |
| Task assigned | The new assignee |
| Comment on a task, task moved, completed or reassigned | The task's followers |
| Ticket comment also posted to a task | The task's followers who weren't already notified about the ticket comment |
| Task comment also posted to a ticket | The ticket's followers who can read it (the team only for an internal note) and weren't already notified about the task comment |
| Task due tomorrow or today | The assignee, or the followers when nobody is assigned, unless they turned reminders off |
| Monitored service goes down or comes back up | Admins and members |
| An alert channel fails to send a down alert | Admins |
| An alert channel fails to send an urgent ticket page, or gives up after 5 tries | Admins, at most once an hour per channel |
| Someone selects **Page the team** | The people the page goes to, except who sent it |
| A page isn't acknowledged in time and goes to every admin | Admins |
| A page can't reach someone on one of their channels after every retry | That person and the admins, at most once an hour per channel |
| Your Telegram chat stops taking pages (bot blocked), or an admin unlinks your channel | You |
| Issue made public | Everyone with Tenzi open sees a message in the corner; the dashboards update by themselves |

## What's next

- [Invite people and manage roles](/admin/invite-people)
- [Control who can sign up](/admin/sign-up)
- [Review the audit log](/admin/audit-log)
