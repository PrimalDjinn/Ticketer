# Plan work in projects

This page explains how the team tracks work in projects: views, tasks and their details, keyboard shortcuts, and
linking support tickets to tasks.

Projects are for the team only. Admins and members can change them; viewers can read them. People outside the team
don't see projects.

## Create a project

1. Select **New** > **Project** at the top of the sidebar, **New project** on the **Projects** page or next to
   **Projects** in the sidebar, or **New project** in the command palette (`Ctrl+K` or `Cmd+K`).
2. Enter a **Name**. Tenzi suggests a **Key** from it; you can change it. The key is 2 to 10 letters or digits,
   starting with a letter, and prefixes task numbers, such as `WEB-12`.
3. Optional: add a **Description** and pick a **Colour**.
4. Select **Create project**.

A new project has four columns: **To do**, **In progress**, **In review** and **Done**.

The sidebar lists projects alphabetically under **Projects**: the first six, the one you're in, and **All projects**
with how many there are. Select **Projects** to collapse the list; Tenzi remembers that for you on this device.

## Create a task

Admins and members create tasks from anywhere:

- **New** > **Task** at the top of the sidebar, then the project;
- **New task** in the command palette (`Ctrl+K` or `Cmd+K`), then the project;
- in a project, **New task** or `C`.

Viewers can't create tasks.

## Change a project's settings

Open a project and select the settings button next to the view tabs. The settings have four tabs:

- **General**: name, description and colour. Admins and members can archive the project here; only admins can delete
  it.
- **Workflow**: the columns. A column marked as done counts tasks in it as finished.
- **Fields**: custom fields for this project's tasks. See [Add custom fields](#add-custom-fields).
- **Labels**: labels shared by all projects and by tickets. Give a label a description to say when it applies; people
  see it when they pick labels.

## Switch views

Each project has four views. The view is kept in the URL, so a link opens the same view.

| View | What it shows |
| --- | --- |
| **Board** | A column per status. Drag cards between columns and within a column. |
| **List** | Tasks grouped by status. |
| **Calendar** | Tasks on their due date, a month at a time. Drag a task to another day to reschedule it. Undated tasks wait in a tray; drag one onto a day to schedule it. You can create a task directly on a day. |
| **Gantt** | Tasks as bars from start date to due date. Drag a bar to move it, or drag its edges to change the start or due date. Zoom by day or week. Tasks without dates are listed under **Unscheduled**. |

Use the filter bar to search tasks and narrow them by assignee, priority and label. To find a task in any project,
type its reference (such as `WEB-12`) or words from its title in the command palette (`Ctrl+K` or `Cmd+K`); see
[Search from anywhere](/use/tickets#search-from-anywhere).

**My tasks** in the sidebar (or `G` then `M`) lists the open tasks assigned to you across projects, grouped by **Overdue**, **Due soon**,
**Later** and **No due date**.

## Keyboard shortcuts

| Key | Action | Where |
| --- | --- | --- |
| `C` | New task | A project |
| `I` | Assign the open task to yourself | A task |
| `/` | Focus the filter bar | A project |
| `Ctrl+B` or `Cmd+B` | Switch between board and list | A project |
| `Ctrl+K` or `Cmd+K` | Open the command palette to search tickets, tasks, chats and pages | Anywhere in the app |
| `Ctrl+Enter` or `Cmd+Enter` | Send a comment, or save the comment you're editing | A comment box |
| `Esc` | Stop editing a comment without saving | A comment you're editing |
| `Esc` | Close the task panel | An open task |

## Work with a task

A task has a title, a description, a status, a priority (**Urgent**, **High**, **Medium**, **Low** or **No
priority**), an assignee, a start date, a due date, labels, subtasks, attachments and comments. The **Activity** tab
records every change.

Under the relations, a task lists its **Links**, links to things elsewhere such as a pull request, and any panels and
**Apps** actions from apps an admin has added.

If an admin has added an agent, you can assign it a task or @mention it in a comment, as you would a teammate. Its
progress shows on the task, with a **Stop** button; its questions and answers appear as comments.

Descriptions and comments are written in Markdown, as on GitHub: `**bold**`, lists, `- [ ]` checklists, `` `code` ``,
code blocks, tables and links. To change the description, click it; the editor shows the Markdown.

### Edit or delete a comment

To change your own comment, select **Edit** under it, change the text, and select **Save**. The comment then shows
**(edited)**; point at it to see when. Nobody can edit someone else's comment. Comments that came from GitHub (marked
**via GitHub**) are edited on GitHub. If the project posts task comments to GitHub, your edit updates the copy there too.

To delete a comment, select **Delete** under it, then **Delete comment**. You can delete your own comments; admins can
delete any comment. A comment with replies stays in the thread as **This comment was removed.**, so the replies aren't
lost. A copy already posted to GitHub stays on GitHub.

Use a fenced `mermaid` code block to draw a diagram in a description or comment:

````markdown
```mermaid
flowchart LR
  Plan --> Implement --> Verify
```
````

Diagrams render in your browser. Select **Mermaid source** to read or copy their source. Invalid or oversized diagrams
show the source with an error message. Diagrams are static images: embedded links and actions are disabled. The same
syntax works in ticket descriptions, public issues and comments.

To assign a task quickly, use the assignee menu on a board card or list row, or press `I` with the task open.

### Follow a task

Followers are notified when someone comments on the task, moves it to another column, completes it, or reassigns it.
They don't hear about their own changes.

- The person who creates a task, its assignee, and anyone who comments follow it automatically.
- To follow any task, select **Follow** at the top of the task. Select **Following** to stop.
- **Followers** in the task's details lists who follows it. Point to it to see their names.

The assignee also gets **assigned you** when they're given the task, and a reminder before it's due. See
[Set up due-date reminders](/admin/reminders). When a repeating task creates its next occurrence, the followers carry
over.

### Link related tasks

In a task, select **Add relation**, choose **Blocked by**, **Blocks** or **Relates to**, and search for the other task
by title or key, such as `WEB-12`. The relation shows on both tasks.

### Repeat a task

Choose a repeat rule in the task's properties: **Daily**, **Weekly**, **Monthly**, **Yearly** or **Every N days**.
When a repeating task moves to a done column, Tenzi creates the next occurrence in the project's first open column.
The next task keeps the title, description, priority, assignee, labels and custom field values, and its dates move
forward by the interval. A task without dates gets a due date counted from today.

### Add custom fields

1. Open the project settings and go to **Fields**.
2. Select **Add field**, enter a name and choose a type: **Text**, **Number**, **Date**, **Select**, **Multi-select**
   or **Checkbox**. Select and multi-select fields need choices.
3. Optional: turn on **Required**.
4. Select **Save fields**.

A project can have up to 20 fields. Removing a field deletes its values from every task when you save.

## Sync with GitHub

A project can be linked to a GitHub repository, so new issues become tasks, tasks become issues, and titles,
descriptions, open or done, labels, mapped assignees and comments stay in step. See [Sync projects with GitHub issues](/admin/github).

## Link tickets to tasks

From a support ticket, admins and members select **Create task in…** and choose a project. The task carries the
ticket's text, and, if you choose, its replies and internal notes as comments. The ticket lists the task and its
status under **Tasks**. See [Hand a ticket to a project](/use/tickets#hand-a-ticket-to-a-project).

A task made from a ticket shows **Support** with links back:

- the ticket, with its reference, title and status;
- the support conversation the ticket was opened from, if any, and whether it's open or closed.

Comments on the ticket can also be posted to its tasks. See
[Post a comment to the conversation and tasks too](/use/tickets#post-a-comment-to-the-conversation-and-tasks-too).

### Post a task comment to the ticket

When a task was made from a ticket, admins and members see **Also post to ticket #**… under the task's comment box.
Use it to tell support what engineering found without writing it twice.

1. Write your comment on the task.
2. Leave **Also post to ticket #**… ticked, or untick it to keep the comment on the task only.
3. Choose how it arrives on the ticket:

   | Choice | What it does |
   | --- | --- |
   | **as an internal note** | Adds it to the ticket as an internal note. Only the team sees it. This is the starting choice for every comment. |
   | **as a reply** | Adds it to the ticket as a reply that the reporter and other people who can see the ticket read. An Open ticket becomes Pending, as with any team reply. |

4. With **as a reply**, if the ticket came from a support conversation, **and to the conversation with** *name* also
   posts the reply in that chat. Untick it to reply on the ticket only.
5. Select **Comment**.

The comment's files go along. On the ticket, the comment shows **from task** *WEB-12* for the team, linking back to the
task; people outside the team never see which task it came from. A comment posted to the ticket from a task isn't
posted back to the task, and a ticket comment posted to a task isn't posted back to the ticket.

Both boxes remember whether you ticked them for the next comment. **as a reply** doesn't: each comment starts as an
internal note, so nothing reaches the customer by habit. Replies inside a thread stay on the task. An internal comment
(see below) can only go to the ticket as an internal note.

### Internal comments on a task

Internal notes copied or posted from a ticket are marked **Internal** on the task, in amber. Comments copied or posted
from a ticket show **from ticket #**… with a link to the ticket comment. Everyone on the team can
read them, as with any task comment. Replies under an internal comment are internal too. Internal comments are never
sent to GitHub, and apps only receive them with the `notes:read` scope.

### Close the support side when a task is done

When a task made from a ticket moves to a done column, on the board, in the list or on the task, Tenzi asks whether
to close the support side too, if the ticket or its conversation is still open:

| Option | What it does |
| --- | --- |
| **Ticket #** … | Marks the ticket **Resolved** (or **Closed**, chosen next to it). The reporter and followers are notified. |
| **Conversation with** … | Closes the support conversation. If the customer writes again, it reopens. |

Both start ticked. Select **Close selected**, or **Leave them open** to change nothing.

## What's next

- [Work with tickets](/use/tickets)
- [Roles and permissions](/reference/roles)
