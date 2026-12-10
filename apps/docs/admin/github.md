# Sync projects with GitHub issues

This page explains how to connect a project to a GitHub repository, so its tasks and the repository's issues stay in
step both ways.

## What syncs

| On GitHub | In Ticketer |
| --- | --- |
| A new issue | A new task in the project's first column |
| Title and description edits | The task's title and description |
| Closing or reopening the issue | Moving the task to the first done column, or back to the first open column |
| Labels | The task's labels, matched by name. Missing labels are created. |
| Assignee changes | The task's assignee, for mapped team members |
| A comment, and edits or deletion of it | A comment on the task, shown with the GitHub user's name and **via GitHub** |

| In Ticketer | On GitHub |
| --- | --- |
| A new task | A new issue, with a link back to the task at the end of the description |
| Title and description edits | The issue's title and body |
| Moving the task into or out of a done column | Closing (as completed) or reopening the issue |
| Labels | The issue's labels. Missing labels are created on the repository. |
| Assignee changes | The issue's mapped assignees. GitHub-only assignees stay in place. |
| A comment, if you turn it on, and its author's edits | A comment by the app, starting with the author's name |

Mentions of people on the team (`@Name`) go to GitHub as their email address, so they don't notify a GitHub user who
happens to have that login, and come back as `@Name`. Other `@handles` are left as written. If the repository is
public, those email addresses are public too.

Priority, due dates and pull requests don't sync. Deleting a task leaves its issue on GitHub; deleting or
transferring an issue unlinks its task. Deleting a task comment in Ticketer leaves its copy on GitHub. When a comment
is deleted on GitHub, its replies written in Ticketer stay, under a note that the comment was removed.

Each project syncs with one repository, and each repository with one project.

## Before you begin

- You need to be an admin in Ticketer to set up the GitHub App, and an owner of the GitHub account or organisation
  that holds the repositories, to install it.
- GitHub must be able to reach your site at `https://<your site>/api/github/webhook`. A site on `localhost` can send
  changes to GitHub, but won't receive them.

## Step 1: Create the GitHub App

Ticketer talks to GitHub through a GitHub App that belongs to you. The quickest way to make one:

1. In Ticketer, open **Settings**, then **GitHub**.
2. Enter an **App name**, which must be unique on GitHub. To own the app with an organisation, enter its login under
   **Organisation**; otherwise it belongs to your GitHub account.
3. Select **Create on GitHub**.
4. On GitHub, check the details and select **Create GitHub App**.

GitHub sends you back to Ticketer with the app's keys saved, encrypted. The app is private: only the account that owns
it can install it.

The app asks for **Issues: read and write** and **Metadata: read**, and receives the **Issues** and **Issue comment**
events.

### Use an existing app instead

Under **Settings → GitHub**, select **I already have an app** and enter its **App ID**, **URL name** (the `<slug>` in
`github.com/apps/<slug>`), **Private key** (the whole `.pem` file) and **Webhook secret**. Give the app the permissions
and events above, and point its webhook at `https://<your site>/api/github/webhook`.

Or set environment variables. Each takes precedence over its field in Settings:

```sh
NUXT_GITHUB_APP_ID=123456
NUXT_GITHUB_APP_SLUG=acme-ticketer
NUXT_GITHUB_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n…"   # \n sequences work
NUXT_GITHUB_WEBHOOK_SECRET=…
```

For GitHub Enterprise Server, also set `NUXT_GITHUB_API_URL` (such as `https://github.example.com/api/v3`) and
`NUXT_GITHUB_WEB_URL` (such as `https://github.example.com`).

## Step 2: Install the app

1. Under **Settings → GitHub**, select **Install on GitHub**.
2. Choose the account or organisation, and either **All repositories** or the ones to sync.
3. Select **Install**. GitHub sends you back to Ticketer, which lists the account under **Installed on**.

To give the app access to more repositories later, select **Repositories** next to the account.

## Step 3: Link a project

Admins and members can link a project.

1. Open the project, open its settings, and go to **GitHub**.
2. Under **Repository**, choose the repository.
3. Choose what syncs:
   - **New tasks become issues**: on by default.
   - **New issues become tasks**: on by default.
   - **Bring in comments from GitHub**: on by default.
   - **Post task comments to GitHub**: off by default, because task comments are meant for the team and the
     repository may be public.
4. Select **Link repository**.

Linking doesn't change existing tasks or issues. To bring in the repository's open issues, select **Import open
issues**. It imports each open issue once, so it's safe to select again.

## Map GitHub assignees

1. As a Ticketer admin, open **Members** and select **GitHub account for _name_** next to an admin or member.
2. Confirm that person's GitHub username with them, enter it under **GitHub username**, and select **Save**.
3. Make sure the person can be assigned issues in the linked repository on GitHub.

Ticketer looks up the account and saves its numeric GitHub ID, so the mapping survives a username change. This is
an admin-confirmed mapping, not a sign-in method. A GitHub account can only map to one member on the configured
GitHub instance. To remove a mapping, use **Unlink** in the same dialog. Saving or removing a mapping does not change
existing assignments.

| Change | What happens |
| --- | --- |
| Assign a mapped member in Ticketer | GitHub adds them and removes other mapped assignees. Assignees without a mapping stay. |
| Clear the assignee in Ticketer | GitHub removes mapped assignees only. Selecting a Ticketer member without a mapping leaves GitHub unchanged. |
| An issue is opened, imported, assigned or unassigned on GitHub | One mapped person becomes the task's assignee. If several are mapped, Ticketer keeps the current assignee rather than picking one arbitrarily. |
| No mapped GitHub assignees remain | Ticketer clears a mapped task assignee but leaves a local-only assignee alone. |

## Work with linked tasks

Links in synced descriptions and comments automatically point to the destination's matching task, issue or comment.
On GitHub, a linked Ticketer task points to its GitHub issue; in Ticketer, that issue points back to its task.
Comment links change only when the comment itself has a stored sync mapping. If no counterpart exists, the original
link stays unchanged. Link labels and code examples stay as written. The sync footer still links back to Ticketer.
Existing text is translated on its next sync; saving a mapping does not rewrite previously synced bodies.

- A task with an issue shows its number, such as **#42**, next to its key. Select it to open the issue. Board cards
  show it too.
- To create an issue for a task that doesn't have one, open the task's **⋯** menu and select **Create issue in
  owner/repo**.
- To send a linked task's current values, including its mapped assignee, select **⋯** > **Sync task to GitHub**. Use
  this after setting up a mapping for an existing assignment or to retry a failed push. This sends Ticketer's values
  to GitHub, not the reverse. Ordinary title, description, status and label edits do not push assignee changes.
- When an issue is closed or reopened on GitHub, the task's followers are notified.

## Unlink a project

In the project's settings, go to **GitHub** and select **Unlink**. Tasks and issues both stay; they stop syncing.

## Troubleshooting

### Changes on GitHub don't arrive

1. On GitHub, open the app's settings and go to **Advanced**. **Recent Deliveries** lists each webhook with
   Ticketer's answer.
2. A **401** answer means the webhook secret in Ticketer doesn't match the app's. Enter it again under
   **Settings → GitHub → Edit**.
3. A connection error means GitHub can't reach your site. Check the **Webhook address** shown in
   **Settings → GitHub**.
4. A failed delivery can be sent again with **Redeliver**. Ticketer applies each delivery once.

### Changes in Ticketer don't reach GitHub

The server log shows the reason under the tag `[github]`. Common causes:

- The app was uninstalled, or lost access to the repository. Check **Repositories** next to the account in
  **Settings → GitHub**.
- **Settings → GitHub** shows a problem with the keys, such as after `NUXT_APP_SECRET` changed. Enter them again.
- If only the assignee is missing, check the mapping in **Members** and make sure that account is assignable in the
  repository. Then use **Sync task to GitHub** to retry.

## What's next

- [Plan work in projects](/use/projects)
- [Environment variables](/reference/environment-variables#github)
