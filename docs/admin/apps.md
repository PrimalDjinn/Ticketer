# Install and manage apps

This page shows admins how to add apps to Ticketer: other software, such as a Slack bridge, a sync with another
tracker or your own tool, that works in Ticketer with its own account. It covers adding an app, its credentials, extra
access, turning it off and uninstalling it. For building one, see [Build an app](/integrate/apps).

## How apps work

- Each app gets its own account, named after it, such as **Deploy bot (app)**. Everything it does shows in history
  under that name. App accounts can't sign in, and they don't appear in the team list or as people you can mention.
- An app acts only within the access you approve, and never with more than a member can do.
- An app can be told about changes through its own webhook, signed with the app's secret.
- An app can add links to tickets and tasks, such as a pull request or a deployment, shown under **Links**.
- An app can add actions, in an **Apps** menu, and panels, cards in the sidebar, to tickets, tasks and support chats.
  They disappear when the app is turned off.
- An app can be an agent: the team can assign it tickets and tasks, or @mention it, and it works on them, reporting
  its progress on the page. Turning it off stops its open work.

## Before you begin

- You're signed in as an admin.

## Add an app

Go to **Settings** > **Apps** and select **Add app**. There are three ways:

- **Create**: for an app you're building yourself. Enter a **Name**, choose its **Access**, and optionally a
  **Webhook address** that receives every event.
- **Paste manifest**: paste the app's JSON manifest, as its developer gives it to you.
- **From address**: enter the address of the app's manifest. Ticketer reads it, and can check it for changes later.

Select **Add app**. Ticketer shows the app's **Token** and **Signing secret** once: copy them into the app's
configuration, then select **I have copied them**.

Some apps install themselves: on the app's own site you select an **Add to Ticketer** link, sign in, and Ticketer shows
what the app will be able to do, what it will be told about and what it adds. Select **Install**. The app receives
its credentials directly.

## Approve more access

When a newer version of an installed app asks for more access, its row shows **Wants more access**, listing what's
new. The app keeps its current access until you select **Approve**. Requests for less access apply straight away.

Ticketer checks installed apps' manifests about once a day. To check now, open the app's actions menu and select
**Check for updates**.

## Turn off, rotate or uninstall

- The switch next to an app turns it off: its tokens and webhook stop until you turn it on again.
- **New token** and **New signing secret** in the actions menu replace them. The old ones stop at once.
- **Deliveries** lists what was sent to the app's webhook in the last 7 days.
- **Uninstall** removes the app, its tokens and its webhook. Its account stays, so history still shows what it did.

## Connected assistants

People on the team can also connect AI assistants, such as the Claude and ChatGPT apps, which then act as that person.
These connections appear under **Account** > **Access tokens** for the person who connected them, and under
**Settings** > **API** for admins, where you can revoke any of them. See
[Connect an AI assistant](/integrate/mcp).

## What's next

- [Build an app](/integrate/apps)
- [Automate routine work](/admin/automations)
- [Control API access](/admin/api)
- [Send events to other tools](/admin/webhooks)
