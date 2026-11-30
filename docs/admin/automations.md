# Automate routine work

This page shows admins how to make Ticketer act by itself: when something happens, such as a ticket being opened, and
the conditions you set hold, it does the actions you choose, such as assigning the ticket or adding a note.

## Before you begin

- You're signed in as an admin.

## Add an automation

1. Go to **Settings** > **Automations** and select **Add automation**.
2. Enter a **Name**. History and notifications show it, so make it say what the automation is for.
3. Under **When**, choose what starts it:

   | When | Starts on |
   | --- | --- |
   | **A ticket is opened** | Every new ticket, from any source. |
   | **A ticket changes** | A change to a ticket's status, assignee, title, urgency or visibility. |
   | **A ticket gets a reply or internal note** | Every reply and internal note. |
   | **A task is created** | Every new task, including tasks from GitHub. |
   | **A task changes** | A change to a task, such as its column, assignee or priority. |
   | **A task gets a comment** | Every task comment. |

4. Optionally, select **Add condition** to limit it. **Labels** **is** a label holds when the ticket or task has it. Choose a field, a test (**is**, **is not**, **contains**,
   **doesn't contain**, **is set**, **is empty**, or **changed** for the change triggers) and a value. All conditions
   must hold. Text tests ignore upper and lower case.
5. Under **Then**, choose what it does. Select **Add action** for more; they run in order.

   | Action | Does |
   | --- | --- |
   | **Set the ticket's status** | Sets **Open**, **Pending**, **Resolved** or **Closed**. |
   | **Assign the ticket** / **Assign the task** | Assigns an admin, a member or an [agent](/admin/apps), or no one. |
   | **Add a note or reply** | Adds an internal note, or a reply the reporter sees if you clear **Internal note**. |
   | **Add a label** | Adds a label to the ticket. |
   | **Set the task's priority** | Sets the priority. |
   | **Add a comment** | Adds a comment to the task. |
   | **Notify someone** | Sends an admin or member a notification with your message. |

6. Select **Add automation**.

The automation's changes show in history and notifications under its name, and its notes and comments come from
**Automations**. Webhooks receive its changes with `"actor": { "type": "automation" }`.

## Examples

- **Urgent tickets go to on-call.** When a ticket is opened, if **Urgency** is **Urgent**: assign the ticket to the
  person on call, and notify them.
- **The customer answered.** When a ticket gets a reply, if **Written by the team** is **No**: set the status to
  **Open**, so the team sees it again.
- **Agents triage new tickets.** When a ticket is opened: assign it to an agent, which then works on it.

## How automations run

- Changes made by automations never start automations, so two automations can't set each other off.
- Each automation does what a member can. Internal notes stay internal.
- The list shows how many times each automation ran and when it last did. If an action fails, for example because the
  assignee is no longer a member, the automation shows **Failed** and the reason; the actions before it stay done. Saving
  the automation clears the message.
- The switch next to an automation turns it off. **Delete** in its actions menu removes it; what it already did stays.

## What's next

- [Install and manage apps](/admin/apps)
- [Send events to other tools](/admin/webhooks)
- [Roles and permissions](/reference/roles)
