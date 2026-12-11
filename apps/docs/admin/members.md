# Manage people's accounts

This page shows admins how to find people on **People**, see when they were last active, change their display name,
send them a password reset link, and suspend or reactivate their account. To see who uses two-factor sign-in (the
**2FA** column) and reset it for someone, see [Require two-factor sign-in](/admin/two-factor).

## Before you begin

- You're signed in as an admin.
- To send password reset links, [email is set up](/admin/email).

## Find people

1. At the bottom of the sidebar, select **People** (or press `Ctrl+K` and type `people`).
2. Narrow the list:
   - type in **Search people…** to match a display name, username or email;
   - use the **Everyone**, **Team** and **External** tabs;
   - choose a role, or **Suspended**, in the role filter (**Any role** shows everyone).

Each row shows the person's picture, display name, `@username` when it differs, and email.

| Column | Shows |
| --- | --- |
| **Last active** | When the person last used Tenzi in a browser. **Not recorded** if they haven't since devices were recorded, or for 90 days. API tokens don't count. |
| **Joined** | When the account was created. |
| **Role** | Their role. See [Invite people and manage roles](/admin/invite-people#change-someone-s-role). |

The other actions are in the **More actions** menu (**…**) at the end of each row.

## Change someone's display name

1. In the person's row, select **…** > **Edit display name**.
2. Enter the **Display name**, or leave it empty to show their username.
3. Select **Save**.

You can't change someone else's username, email address or password: they do that on their
[**Account** page](/use/account).

## Send a password reset link

1. In the person's row, select **…** > **Send password reset link**.

Tenzi emails a reset link to the person's own address. It works once, for one hour; you never see it.

| Message | Cause |
| --- | --- |
| `Email isn’t set up. Set it up under Settings > Email first.` | No mail transport. See [Set up email](/admin/email). |
| `This account signs in without a password (single sign-on or another app)` | The person has no password to reset. |
| `Passwords are managed by …` | Single sign-on is required on this site. |
| `Reactivate the account first` | The account is suspended. |

## Suspend an account

Suspend someone to stop their access without deleting anything, for example when they leave or while you look into
something.

1. In the person's row, select **…** > **Suspend…**.
2. Read the summary and select **Suspend account**.

The row shows **Suspended**. From that moment:

- they're signed out on every device, including the desktop and mobile app, and can't sign in with a password,
  single sign-on, a reset link, or a login link or launch link from another app;
- their access tokens and connected AI assistants are refused with `account_suspended`;
- they can't be assigned tickets, tasks or support chats, or be @mentioned, and they get no push or notification
  email;
- their open tickets (**Open** or **Pending**) and open support chats go back to the unassigned queue, so customers
  aren't left waiting; the confirmation says how many;
- their tasks stay assigned to them, marked **Suspended**, until you reassign them;
- everything they wrote stays, under their name.

You can't suspend yourself or the last admin who can sign in.

## Reactivate an account

1. In the person's row, select **…** > **Reactivate**.
2. Select **Reactivate**.

They can sign in again, and their access tokens work again unless they expired. Devices signed out by the suspension
stay signed out.

::: tip
If every admin is locked out on a Node or Docker deployment, `pnpm admin --email <email>` makes that account an admin
again and lifts its suspension. See [Command-line tool](/reference/cli).
:::

## What's next

- [Invite people and manage roles](/admin/invite-people)
- [Require two-factor sign-in](/admin/two-factor)
- [Delete accounts and personal data](/admin/delete-accounts)
- [Roles and permissions](/reference/roles)
