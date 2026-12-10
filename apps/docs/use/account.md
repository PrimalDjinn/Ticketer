# Manage your account

This page explains how to change your profile on the **Account** page: your picture, display name, username, email
address and time zone. It also shows how to see where you're signed in and sign other devices out.

## Before you begin

- You have a registered account. Guests have no **Account** page.
- To open it, open the user menu at the bottom of the sidebar and select **Account**.

## Change your profile picture

1. Under **Your profile**, select **Upload picture** (or **Change picture**).
2. Choose a PNG, JPEG or WebP file of at most 2 MB.

Your picture replaces your initials wherever your name appears: comments, assignees, followers and chats. People only
see it next to your name where they can already see you; people outside the team see it on the tickets you answer.
Select **Remove** to go back to your initials.

## Change your display name

Your display name is what people see. Your username stays your `@handle` for mentions.

1. Under **Your profile**, enter a **Display name**, for example `Jane Doe`. Leave it empty to show your username.
2. Select **Save profile**.

| Rule | Limit |
| --- | --- |
| Length | Up to 60 characters |
| Characters | Letters, numbers, spaces and punctuation. Not `@`, and no invisible formatting characters. |

Admins can also change your display name. Notifications that were already sent keep the name they had.

## Change your username

Your username is unique and is how people mention you: typing `@` in a comment inserts `@username`.

1. Under **Your profile**, change **Username**. Ticketer tells you if it's taken.
2. Select **Save profile**.

| Rule | Limit |
| --- | --- |
| Characters | 3 to 30 letters, numbers or underscores |
| Changes | At most 5 attempts a day |

Mentions written before the change keep the old `@username` as text; they still notified you when they were written.

## Change your email address

Ticketer sends a link to the new address and changes your email only when you open it.

1. Next to **Email**, select **Change email**.
2. Enter the **New email address** and your **Current password**.
3. Select **Send confirmation link**.
4. Open the email sent to the new address and select **Confirm this address**, then **Confirm email address**.

The link works once, for 24 hours. Until you confirm, the **Account** page shows **Waiting for you to confirm …**;
select **Cancel change** to stop it. After the change, your old address gets an email saying the address changed,
and you sign in with the new one.

You can't change your email here when:

| Situation | What to do |
| --- | --- |
| You sign in without a password (single sign-on, or a link from another app) | Change it at your identity provider or in that app. |
| Single sign-on is required on this site, and you're not an admin | Change it at your identity provider. |
| Another account uses the new address | Use another address, or ask an admin. |

## Set your time zone

1. Under **Your profile**, choose a **Time zone**, for example `Africa/Nairobi`. **Same as this browser** follows the
   device you're using.
2. Select **Save profile**.

## See where you're signed in

**Signed-in devices** lists every browser signed in to your account, with the browser and system, when it was last
active and its network address. **This device** marks the browser you're using.

- To sign out one device, select **Sign out** in its row. Signing out **This device** signs you out here.
- To sign out every other device, select **Sign out everywhere else**.

A signed-out device goes to the sign-in page on its next request. Devices not used for 90 days are removed and signed
out.

Some changes sign out your other devices for you:

| Change | Effect |
| --- | --- |
| You change your password | Every other device is signed out. |
| You reset your password with a reset link | Every device is signed out; the browser you reset in is signed in. |
| An admin suspends your account | Every device is signed out. |

Access tokens (under **Access tokens**) aren't devices: they keep working until you revoke them. The same goes for the
desktop and mobile app: it stays signed in until you sign out in the app, or revoke **Tenzi app** under
**Access tokens**. See [Use the desktop and mobile apps](/use/apps#sign-out).

## What's next

- [Use the desktop and mobile apps](/use/apps)
- [Get notifications](/use/notifications)
- [Delete accounts and personal data](/admin/delete-accounts#delete-your-own-account)
- [Roles and permissions](/reference/roles#your-account)
