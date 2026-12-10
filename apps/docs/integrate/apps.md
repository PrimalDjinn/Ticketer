# Build an app

This page shows developers how to build an app for Ticketer: software that runs on your own server and works in
Ticketer with its own account. It covers the manifest, the two ways an app is installed, tokens, events and links.

An app uses the same [API](/integrate/api) and [webhooks](/integrate/webhooks) as any script, with three
differences: it acts as its own account rather than a person, an admin approves what it can do, and it can be installed
on any Ticketer with one sign-in.

## Before you begin

- A server with an `https://` address that Ticketer can reach, for the app's webhook and its OAuth redirect.

## Write a manifest

The manifest describes the app in JSON:

```json
{
  "manifestVersion": 1,
  "name": "Deploy bot",
  "description": "Links deployments to tickets and tasks.",
  "homepage": "https://deploy-bot.example.com",
  "icon": "https://deploy-bot.example.com/icon.png",
  "redirectUrls": ["https://deploy-bot.example.com/ticketer/callback"],
  "scopes": ["tickets:read", "tickets:write", "tasks:read", "tasks:write"],
  "webhook": {
    "url": "https://deploy-bot.example.com/ticketer/events",
    "events": ["ticket.created", "task.updated"]
  }
}
```

| Field | Required | Description |
| --- | --- | --- |
| `manifestVersion` | Yes | `1`. |
| `name` | Yes | Up to 60 characters. The app's account is named "*name* (app)". |
| `description` | No | Shown when the app is installed. |
| `homepage`, `icon` | No | `https://` addresses. |
| `redirectUrls` | For installing with OAuth | Where Ticketer may send the admin back after installing. |
| `scopes` | No | What the app may do; see [scopes](/integrate/api#what-a-token-can-do). It can never do more than a member. |
| `webhook.url`, `webhook.events` | No | Where events go, and which: event types, or `["*"]` for all. |
| `webhook.includeNotes`, `webhook.includeEmails` | No | Send internal notes and email addresses too. Each needs the matching scope (`notes:read`, `people:read`). |
| `bot.assignable`, `bot.mentionable` | No | Make the app an [agent](#build-an-agent): people can assign it tickets and tasks, or @mention it. |
| `interactions.url`, `extensions` | No | [Actions and panels](#add-actions-and-panels). |

Unknown fields are ignored.

## Get installed

There are two ways.

**Custom app (one Ticketer).** An admin adds the app in **Settings** > **Apps**, from the form, by pasting the
manifest, or from its address, and copies the token and signing secret into your app's configuration. See
[Install and manage apps](/admin/apps).

**With OAuth (any Ticketer).** Serve the manifest at a stable `https://` address: that address is your app's
`client_id`. To install, send an admin to Ticketer's authorization endpoint with PKCE:

```text
https://tickets.example.com/oauth/authorize
  ?response_type=code
  &client_id=https://deploy-bot.example.com/ticketer/manifest.json
  &redirect_uri=https://deploy-bot.example.com/ticketer/callback
  &code_challenge=<base64url SHA-256 of your code_verifier>
  &code_challenge_method=S256
  &state=<random>
```

Ticketer reads the manifest, shows the admin what the app will be able to do, and on **Install** sends them back to
your `redirect_uri` with `code`, `state` and `iss`. Exchange the code:

```bash
curl -X POST https://tickets.example.com/oauth/token \
  -d grant_type=authorization_code -d code=<code> \
  -d client_id=https://deploy-bot.example.com/ticketer/manifest.json \
  -d redirect_uri=https://deploy-bot.example.com/ticketer/callback \
  -d code_verifier=<your code_verifier>
```

```json
{
  "access_token": "tka_…",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "tkr_…",
  "scope": "tickets:read tickets:write tasks:read tasks:write",
  "webhook_secret": "whsec_…"
}
```

Store all three per Ticketer installation. `webhook_secret` comes only with this first exchange. The access token lasts
an hour; get a new pair with `grant_type=refresh_token&refresh_token=<refresh_token>`. Each refresh token works once.
Ticketer's endpoints are listed at `/.well-known/oauth-authorization-server`.

`/oauth/token` answers `429` with `"error": "temporarily_unavailable"` and a `Retry-After` header after 30 requests in
10 minutes from one `client_id` and address, or 30 refused codes and refresh tokens from one address in 15 minutes.
Refresh when the access token is about to expire, not on every call.

When you publish a manifest that asks for more scopes, the app keeps its current access until an admin approves; your
token's `scope` tells you what it has.

## Use the API and events

- Call the [API](/integrate/api) and the [MCP server](/integrate/mcp) with `Authorization: Bearer tka_…`. Everything
  the app does shows in history as the app, and events carry `"actor": { "type": "app", "name": "Deploy bot" }`. Skip
  events whose actor is your app, so you don't react to your own changes.
- Your webhook receives the manifest's events in the [webhook format](/integrate/webhooks), signed with the app's
  signing secret.
- If an admin turns the app off, calls fail with `403` and `data.code: "app_disabled"`.

## Link things to tickets and tasks

`POST /api/v1/tickets/{id}/links` or `/api/v1/tasks/{id}/links` shows a link under **Links** on the ticket or task:

```json
{ "url": "https://github.com/acme/web/pull/42", "title": "Fix export (#42)", "subtitle": "acme/web", "status": "Merged" }
```

Posting the same `url` again updates the link, so you can keep its `status` current. Links are visible to the team
only. `DELETE /api/v1/links/{id}` removes one.

## Add actions and panels

An app can add **actions**, listed in an **Apps** menu, and **panels**, cards in the sidebar, to tickets, tasks and
support chats. Declare them in the manifest, with the address Ticketer sends requests to:

```json
{
  "interactions": { "url": "https://crm.example.com/ticketer/interactions" },
  "extensions": [
    { "type": "ticket.panel", "key": "customer", "label": "Customer" },
    { "type": "ticket.action", "key": "share", "label": "Share to Slack…" }
  ]
}
```

Types are `ticket.action`, `task.action`, `conversation.action`, `ticket.panel`, `task.panel` and
`conversation.panel`. `key` is up to 40 lowercase letters, digits, `-` and `_`; `label` up to 40 characters.

When someone opens the page (panels) or picks the action, Ticketer sends a `POST` to `interactions.url`, signed like a
[webhook](/integrate/webhooks#check-the-signature) with the app's signing secret. Verify it the same way.

```json
{
  "id": "int_01m8…",
  "type": "panel",
  "key": "customer",
  "extension": "ticket.panel",
  "subject": { "type": "ticket", "id": 42 },
  "user": { "id": "01M7…", "name": "alice" },
  "action": null,
  "values": null
}
```

`type` is `panel`, `action` (the menu item was picked), `button` (a button in your card, with its `action`) or
`submit` (your card's form, with `values`). Panels load for anyone on the team; actions, buttons and forms are for
admins and members.

Answer within 5 seconds with JSON, all fields optional:

| Field | Does |
| --- | --- |
| `card` | A card to show: in the panel, or in a dialog for actions. For a button or form, it replaces the card. |
| `toast` | `{ "title", "description", "color" }`: a short message. `color` is `success`, `error`, `warning`, `info` or `neutral`. |
| `openUrl` | An `https://` address to open in a new tab. |
| `refresh` | `true` to reload the page's data, after your app changed something through the API. |

An action's dialog closes when an answer has no `card`.

### Cards

A card is `{ "title": "…", "blocks": [ … ] }`, up to 50 blocks and 32 KB. Ticketer draws it with its own components,
in the viewer's theme. Unknown block types are skipped, so newer blocks don't break older Ticketers.

| Block | Fields |
| --- | --- |
| `text` | `markdown`: Markdown, without HTML |
| `fields` | `items`: `[{ "label", "value" }]` |
| `list` | `items`: `[{ "title", "subtitle", "url", "status" }]` |
| `badge` | `label`, `color` |
| `divider` | None |
| `image` | `url` (`https://` only), `alt` |
| `actions` | `items`: up to 5 `{ "label", "action", "style" }` buttons; `style` is `primary`, `neutral` or `danger` |
| `input`, `textarea` | `name`, `label`, `placeholder`, `value` |
| `select` | `name`, `label`, `options`: `[{ "label", "value" }]`, `value` |
| `checkbox` | `name`, `label`, `value` (true or false) |

A card with inputs and no buttons gets a **Send** button that submits the form.

```json
{
  "card": {
    "title": "Acme CRM",
    "blocks": [
      { "type": "fields", "items": [{ "label": "Plan", "value": "Pro" }, { "label": "Seats", "value": "12" }] },
      { "type": "list", "items": [{ "title": "INV-1042", "subtitle": "Overdue", "status": "Unpaid", "url": "https://crm.example.com/inv/1042" }] },
      { "type": "actions", "items": [{ "label": "Extend trial", "action": "extend", "style": "primary" }] }
    ]
  }
}
```

## Build an agent

An agent is an app people hand work to, as they would a teammate. With `bot.assignable` in the manifest, admins and
members can choose it as the **Assignee** of a ticket or task; with `bot.mentionable`, they can @mention it in a comment
or internal note.

```json
{
  "scopes": ["tickets:read", "tickets:write", "notes:write", "tasks:read", "tasks:write"],
  "webhook": { "url": "https://triage.example.com/ticketer/events", "events": [] },
  "bot": { "assignable": true, "mentionable": true }
}
```

Each assignment or mention starts a **session**. Your webhook receives these events, whatever `events` lists; no
other webhook receives them:

| Event | When | `data` |
| --- | --- | --- |
| `agent.session.created` | The app was assigned or mentioned. | `session` (`id`, `state`, `trigger`: `assigned` or `mentioned`), `subject` (`type`: `ticket` or `task`, `id`), `prompt`, `from` |
| `agent.session.prompted` | Someone mentioned the app again while a session is open, or answered its question. | The same; `prompt` is the new text. |
| `agent.session.stopped` | An admin or member selected **Stop**. Stop working. | The same, `prompt` null. |

`prompt` is the comment's text. When it comes from an internal note and the app doesn't have `notes:read`, `prompt` is
null and `promptHidden` is true.

Report what you do on the session with `POST /api/v1/agent-sessions/{id}/activities` and the app's token:

```bash
curl -X POST https://tickets.example.com/api/v1/agent-sessions/as_01m8…/activities \
  -H "Authorization: Bearer tka_…" -H "Content-Type: application/json" \
  -d '{ "type": "thought", "body": "Looking for similar tickets" }'
```

| `type` | Shown | Session becomes |
| --- | --- | --- |
| `thought` | In the session, in italics | Working |
| `action` | In the session | Working |
| `elicitation` | In the session, and posted as a comment by the app: a question for the team | Needs an answer |
| `response` | In the session, and posted as a comment by the app | Done |
| `error` | In the session | Stopped |

On tickets, questions and responses are internal notes, which needs `notes:write`. Send `"internal": false` to post a
reply the reporter sees instead. On tasks, they're comments and need `tasks:write`. When someone on the team comments
while the session needs an answer, you receive `agent.session.prompted` with their comment.

`GET /api/v1/agent-sessions/{id}` returns the session and its activities. `PATCH` it with `{ "state": "active" }` or
`{ "state": "complete" }`, or with `externalUrl`, an `https://` address where people can follow the work in your app.
Only the app's own token can read or change its sessions.

Comments and changes made with an app's token never start or prompt sessions, so agents can't set each other off.
Turning the app off or uninstalling it stops its open sessions.

## What's next

- [Use the API](/integrate/api)
- [Receive webhooks](/integrate/webhooks)
- [Install and manage apps](/admin/apps)
