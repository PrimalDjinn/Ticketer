# Manage your account

This page explains how to change your profile on the **Account** page: your picture, display name, username, email
address and time zone. It also shows how to protect your sign-in with a second factor or a passkey, and how to see
where you're signed in and sign other devices out.

## Before you begin

- You have a registered account. Guests have no **Account** page.
- To open it, open the user menu at the bottom of the sidebar and select **Account**. The same menu goes straight to
  **Notification preferences**, **Personal paging** (the team) and **Two-factor sign-in**. You can also press
  `Ctrl+K` and type a section's name, such as `two-factor` or `devices`.

The page lists its sections on the side (at the top, as a menu, on a phone): **Profile**, **Notifications**,
**Paging** (the team), **Two-factor sign-in**, **Signed-in devices**, **Access tokens** (the team), **Password** and
**Delete account**. Select one to go to it. Links to a section, such as `/account#paging`, open it the same way.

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

1. Under **Your profile**, change **Username**. Tenzi tells you if it's taken.
2. Select **Save profile**.

| Rule | Limit |
| --- | --- |
| Characters | 3 to 30 letters, numbers or underscores |
| Changes | At most 5 attempts a day |

Mentions written before the change keep the old `@username` as text; they still notified you when they were written.

## Change your email address

Tenzi sends a link to the new address and changes your email only when you open it.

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

Home uses this time zone to decide which tasks are due today or coming up this week.

## Turn on two-factor sign-in

With two-factor sign-in, a stolen password isn't enough to get into your account: after your password, Tenzi asks
for a code from an authenticator app or for a passkey. You find it under **Two-factor sign-in** on the **Account**
page.

Two-factor sign-in is for accounts with a password. If you sign in with single sign-on, your identity provider's own
two-factor protects your account, and this section says so instead.

Security changes ask for your password first (**Confirm your password**). After you confirm, or after you sign in,
you aren't asked again on that browser for 15 minutes.

### Set up an authenticator app

You need an app that shows 6-digit codes, such as Google Authenticator, Microsoft Authenticator, 1Password or
Bitwarden.

1. Next to **Authenticator app**, select **Set up**.
2. Scan the QR code with the app. If you can't scan it, select **Can't scan it? Enter a key instead** and type the key
   into the app as a time-based key.
3. Enter the 6-digit code the app shows, then select **Turn on**.
4. Save your recovery codes (see below), then select **I've saved them**.

If the code isn't accepted, check that the time on your phone is set automatically. Tenzi accepts the current code
and the ones 30 seconds before and after it. Each code works once.

### Add a passkey

A passkey uses your fingerprint, face or screen lock, or a security key such as a YubiKey. You can add several, one per
device.

1. Next to **Passkeys**, select **Add a passkey**.
2. Enter a **Name** you'll recognise, for example `Work laptop`, then select **Continue**.
3. Follow your browser's or password manager's prompt.

Adding your first passkey turns on two-factor sign-in, as setting up an authenticator app does: the **Add a passkey**
window says **Adding a passkey turns on two-factor sign-in**, and you get recovery codes to save. From then on, sign-in
with your password also asks for a passkey or a recovery code.

A passkey works two ways:

- **After your password**, as your second factor: select **Use a passkey** when Tenzi asks for a code.
- **On its own**: on the sign-in page, select **Sign in with a passkey**. It asks for your fingerprint, face, PIN or
  screen lock, so it counts as both factors.

Passkeys synced by a password manager (iCloud Keychain, Google Password Manager, 1Password) show **Synced**. A passkey
works only on the host you added it on, for example `tickets.example.com`. If several workspaces share that host under
different paths (`/acme`, `/globex`), your browser may offer passkeys from all of them: pick the one for this
workspace. You get an email whenever a passkey is added to your account.

To remove one, select **Remove** in its row.

### Save your recovery codes

When you add your first authenticator app or passkey, Tenzi turns two-factor sign-in on and shows 10 recovery codes,
like `7k2qd-m9xwe`. Each one signs you in once if you lose your phone or your passkeys.

- Select **Copy** or **Download** and keep them somewhere safe, such as a password manager. They're shown only once.
- The **Recovery codes** row shows how many are left. When you use one, you get an email saying how many remain.
- To replace them all, select **Make new codes**. The old ones stop working.

### Sign in with two-factor sign-in

1. Enter your email and password and select **Sign in**.
2. Enter the 6-digit code from your app and select **Verify**. Or select **Use a passkey**, or **Use a recovery code**
   and enter one of your codes.

The second step must be done within 10 minutes. After 5 wrong codes in 15 minutes, the second step is paused for that
account, as with wrong passwords.

Resetting your password doesn't turn two-factor sign-in off: after you choose a new password, Tenzi asks for your
code, passkey or recovery code before signing you in.

### Turn two-factor sign-in off

Two-factor sign-in stays on while you have an authenticator app or at least one passkey. Removing the last one turns it
off, your recovery codes stop working, and you get an email saying so.

If your team's admins require two-factor sign-in, you can't remove your last app or passkey. Add another first.

### Lost your phone and your recovery codes

Ask an admin of your team to reset your two-factor sign-in. They remove your app, passkeys and recovery codes, and you
get an email; then your password alone signs you in. Set up two-factor sign-in again right after. See
[Troubleshooting](/reference/troubleshooting#two-factor-sign-in).

### What two-factor sign-in doesn't cover

| Way in | Asks for the second factor? |
| --- | --- |
| Email and password on the sign-in page | Yes |
| A new password from a reset link | Yes |
| **Sign in with a passkey** | No: the passkey is both factors |
| Single sign-on | No: your identity provider decides |
| A login link or signed link from another app your team connected | No: that app signed you in. Team accounts can't sign in this way. |
| The owner sign-in link from your hosting service (hosted workspaces) | No: the hosting service signed you in. The link works once, within 10 minutes. |
| Access tokens and connected AI assistants | No: they were created after you signed in. Revoke them under **Access tokens** if you no longer trust them. |

## See where you're signed in

**Signed-in devices** lists every browser signed in to your account, with the browser and system, when it was last
active and its network address. Sign-ins of the desktop and mobile app are listed too, as **Tenzi app on Android** (or
the system it runs on). **This device** marks the browser or app you're using. The list works in the app as well.

- To sign out one device, select **Sign out** in its row. Signing out **This device** signs you out here. Signing out
  an app also stops push notifications to that phone.
- To sign out every other device, select **Sign out everywhere else**.

A signed-out device goes to the sign-in page on its next request. Devices not used for 90 days are removed and signed
out.

Some changes sign out your other devices for you:

| Change | Effect |
| --- | --- |
| You change your password | Every other device is signed out, including the desktop and mobile app everywhere except where you made the change. |
| You reset your password with a reset link | Every device is signed out, including the app; the browser you reset in is signed in (after the second factor, if two-factor sign-in is on). |
| An admin resets your two-factor sign-in | The desktop and mobile app is signed out everywhere. Sign in again with your password. |
| An admin suspends your account | Every device is signed out, including the app. |

Access tokens (under **Access tokens**) aren't devices: they keep working until you revoke them. The desktop and
mobile app stays signed in until you sign out in the app or one of the changes above happens. See
[Use the desktop and mobile apps](/use/apps#sign-out).

## What's next

- [Use the desktop and mobile apps](/use/apps)
- [Get notifications](/use/notifications)
- [Get paged](/use/paging): Telegram, ntfy and what pages you, under **Account** > **Paging** (the team)
- [Require two-factor sign-in](/admin/two-factor) (admins)
- [Delete accounts and personal data](/admin/delete-accounts#delete-your-own-account)
- [Roles and permissions](/reference/roles#your-account)
