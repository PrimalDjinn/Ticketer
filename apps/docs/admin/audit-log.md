# Review the audit log

This page shows admins how to see who changed people, security settings, instance settings, apps and monitoring, and
who signed in. Use the audit log to answer "who turned this off?", to review access after someone leaves, or to look
into failed sign-ins.

**Before you begin**

- You need the Admin role. Nobody else can see the audit log, and it isn't available through the API.

## Open the audit log

1. Go to **Settings** > **Audit log**.
2. Each row shows the time, who acted, what they did and what it was done to. Select a row to see its details: the
   fields that changed with their values before and after, the IP address and the browser.

Newest entries come first, 50 to a page.

## Filter the list

| Filter | Shows |
| --- | --- |
| **Who** | What one person, app or automation did. Lists everyone who appears in the log. |
| **Area** | **People**, **Security**, **Settings**, **Apps and connections** or **Monitoring**. |
| **From** and **To** | Entries between those days, in your time zone. Leave one empty for an open range. |

Select **Clear** to remove the filters. The filters are part of the page address, so you can share a filtered view
with another admin.

## Export to CSV

Select **Export CSV** to download the entries that match the current filters, newest first, up to 10,000 entries.
Narrow the date range to export more in several files. Times in the file are in UTC.

## What's recorded

| Area | Entries |
| --- | --- |
| People | Accounts created (first admin, invitation or open sign-up), role changes, invitations sent, resent and revoked, accounts deleted by an admin, by an app or by their owner |
| Security | Sign-ins (password, with the second factor used; passkey; single sign-on; login links from apps), failed sign-ins and failed two-factor steps, password changes and resets, two-factor sign-in turned on and off, authenticator apps set up and removed, passkeys added and removed, new recovery codes, two-factor reset by an admin, access tokens created and revoked, apps and AI assistants connected with OAuth, changes to **Who can sign up**, **Sign-in** (including **Require two-factor sign-in for the team**), **Bot protection** and the **Allow access tokens** switch, workspace exports started and downloaded (by an admin or the hosting service) |
| Settings | Changes to **Email**, **AI**, **Branding** (including the logo), **Reminders**, **Push notifications** and **GitHub**; **Send due reminders now**; automations created, changed, turned on or off and deleted |
| Apps and connections | Apps installed, turned on or off, given more access, refreshed and uninstalled; app secrets and tokens replaced; integrations added, changed, deleted and given new keys; webhooks added, changed, deleted and given new secrets |
| Monitoring | Monitors and alert channels added, changed and deleted, which urgent tickets a channel gets and how much of them, and paging settings (limits, guest paging, the heartbeat; its address is recorded as changed, never its value) |

Each entry records:

- **Who**: a person, an app (through its token or key), an automation, or Ticketer itself. For a failed sign-in,
  nobody is signed in, so it shows **Someone not signed in**.
- **When**, and the **IP address** and **browser** of the request.
- **What** changed: the names of the fields, and their values before and after when they're safe to keep.

Tests (such as **Send test** on the **Email** page), previews and reads aren't recorded.

## What's never stored

The audit log never stores a secret. When a password, key, token, client secret, webhook secret, signing secret or
SMTP password changes, the entry lists the field's name, for example `password` or `apiKey`, without its value. The
same goes for addresses and settings that can carry credentials: webhook and monitor addresses, monitor headers and
keywords, and alert channel settings.

Each kind of entry keeps only the fields on a fixed list. A setting added to Ticketer later is recorded by name only
until it's added to that list.

## Failed sign-ins

A failed password sign-in records the reason (`wrong_password`, `no_password` or `unknown_account`) and how many
failed sign-ins came from the same address in the last hour. It never records the password that was tried.

When the email address belongs to an account, the entry shows that account. When it doesn't, the address isn't kept,
because people sometimes type their password into the email box.

After 100 failed sign-ins from one address in an hour, Ticketer stops recording more from that address until the hour
is over, so a script can't fill the log. The server log still notes them.

Failed single sign-on and failed login links are recorded too, with the reason Ticketer refused them.

A failed two-factor step (**Failed the second sign-in step**) records the method (`authenticator`, `recovery_code` or
`passkey`), the reason (`wrong_code`, `code_reused` or `passkey_refused`) and the account. The code that was typed is
never stored, right or wrong. The same cap of 100 an hour per address applies.

## How long entries are kept

| Kept | For |
| --- | --- |
| The entry: who, when, what, the target and the details | 365 days |
| The IP address and browser | 90 days, long enough to look into an incident; then they're removed from the entry |

Ticketer applies both every hour.

## Deleted accounts

When an account is deleted, its name and email address are removed from the audit log. Its entries stay, under the
account's ID, and show **Deleted user**. The entry for the deletion itself shows the account ID only. See
[Delete accounts and personal data](/admin/delete-accounts).

## What's next

- [Roles and permissions](/reference/roles)
- [Invite people and manage roles](/admin/invite-people)
- [Control API access](/admin/api)
- [Delete accounts and personal data](/admin/delete-accounts)
- [Export your workspace's data](/admin/export-data)
