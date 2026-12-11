# Require two-factor sign-in

This page explains how admins require two-factor sign-in for the team, see who uses it, and reset it for someone who
lost their phone and their recovery codes. How people turn it on for themselves is in
[Manage your account](/use/account#turn-on-two-factor-sign-in).

## Before you begin

- You're an admin.
- Your own account has two-factor sign-in on (**Account** > **Two-factor sign-in**). Tenzi won't let you require
  it until you do, so you can't lock yourself out.
- To reset someone's two-factor sign-in, email should be set up ([Set up email](/admin/email)) so they're told.

## Who two-factor sign-in applies to

| Account                                                                                                                          | Two-factor sign-in                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Signs in with a password (team or outside the team)                                                                              | Can turn it on under **Account**.                                                                                   |
| Signs in with single sign-on only                                                                                                | Not offered: your identity provider's two-factor protects the account. Turn on two-factor at the provider.          |
| Signed in by another app (login links, signed launch links)                                                                      | That app authenticated the person, so Tenzi doesn't ask again. These links only sign in people outside the team. |
| The workspace owner, through the hosting service's sign-in link ([managed mode](/guide/managed-mode#create-the-workspace-owner)) | The hosting service authenticated the owner, so Tenzi doesn't ask again. The link works once, within 10 minutes. |
| Guests                                                                                                                           | Not offered.                                                                                                        |

Access tokens and AI assistants connected with OAuth keep working with or without two-factor sign-in: they were created
by someone who was signed in. To cut one off, revoke it under **Settings** > **API access**.

## Require two-factor sign-in for the team

1. Go to **Settings** > **Sign-in**.
2. Under **Two-factor sign-in**, turn on **Require two-factor sign-in for the team**.

The change applies within about 15 seconds. What happens next:

| Who                                                                           | What they see                                                                                                                                                            |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Admins, members and viewers who sign in with a password and haven't set it up | At their next page or request, the **Set up two-factor sign-in** page. Nothing else opens until they add an authenticator app or a passkey. **Sign out** is still there. |
| Team members who already use it                                               | Nothing changes. They can't remove their last app or passkey while it's required.                                                                                        |
| People outside the team                                                       | Nothing: they can still choose.                                                                                                                                          |
| Single sign-on accounts                                                       | Nothing: their identity provider handles it.                                                                                                                             |

The page shows how many team members haven't set it up yet. The **2FA** column on **People** shows who has (**On**),
who hasn't (**Off**), and who signs in with single sign-on (**SSO**).

To stop requiring it, turn the switch off. People who turned it on keep it.

## Reset someone's two-factor sign-in

Do this when someone lost their phone or passkeys and their recovery codes. Check that it's really them by some way
other than email first, such as a call or a chat you trust.

1. Go to **People** (at the bottom of the sidebar).
2. In the person's row, select the **…** menu, then **Reset two-factor sign-in…**.
3. Select **Reset two-factor**.

Their authenticator app, passkeys and recovery codes are removed, and their password alone signs them in. They get an
email saying an admin reset it. If the team requires two-factor sign-in, they're sent to set it up again after they
sign in. The desktop and mobile app is signed out on every device, because the lost phone may still have it open.
You can't reset your own: use your **Account** page.

If they also forgot their password, send them a password reset link from the same menu. A reset link alone never turns
two-factor sign-in off.

## What's recorded

The audit log records two-factor sign-in turned on and off, authenticator apps set up and removed, passkeys added and
removed, new recovery codes, resets by an admin, changes to the requirement, and failed second steps. Codes are never
stored. See [Review the audit log](/admin/audit-log).

Wrong codes are limited like wrong passwords: 5 in 15 minutes per account, 30 in 15 minutes per network address. See
[Protect forms from bots](/admin/bot-protection#limits-on-sign-in-and-account-forms).

## What's next

- [Manage people's accounts](/admin/members)
- [Set up single sign-on](/admin/single-sign-on)
- [Roles and permissions](/reference/roles#administration)
