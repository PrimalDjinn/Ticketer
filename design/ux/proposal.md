# Tenzi dashboard UX overhaul: audit and proposal

Status: **reviewed** (design only; no production page changes yet).

> **Superseded by [`decisions.md`](decisions.md) where they differ.** After the review (`review.md`), the plan is
> five packages instead of ten PRs:
>
> - **Sidebar**: Operations (Monitoring, Paging, Status page) sits above a collapsible, alphabetical project list; People and Settings sit in the footer.
> - **Home** drops team load and health: one page alert, then Needs you beside Unassigned chats and tickets.
> - **Settings** separates Needs attention from Optional.
> - **Tickets**: the split view is deferred in favour of a better table and detail.
> - **Account** gets an in-page section index instead of sub-pages.
> - **+ New** has no global Page the team.
>
> The audit (§ 1) and naming (§ 3) stand. The current prototypes are the `-v2` screenshots in `prototypes/`; the
> others show the first draft.
> Branch: `feat/ux-overhaul`. Prototypes: `apps/web/app/design/` at `/_design` (dev only; see § 9).
> Screenshots: `design/ux/current/` (today, seeded data) and `design/ux/prototypes/` (proposal).
> Design contract: [`DESIGN.md`](../../DESIGN.md) (tokens, components, voice, craft checklist). The proposal, the
> prototypes and every later PR follow it.

> The owner: "zoom out and improve the UX of the dashboard, even I was getting lost."

The product does a lot: a support desk (tickets), customer chat, projects and tasks, uptime monitoring, paging,
AI, apps and integrations. Most individual pages are good. The problem is the shell: where things live, what they're
called, and how you get between them. This proposal mostly **moves and renames**; it rewrites very little.

---

## 1. Audit: what's wrong today

Findings are ordered by how much fixing them helps, biggest first. Each cites the code. Findings about hierarchy or
discoverability also cite a screenshot in `current/` or a click path. Paths are under `apps/web/app/` unless stated.
Things I couldn't support with evidence were dropped.

### F1. The sidebar doesn't say what's daily work and what's administration

- **Evidence**: `layouts/default.vue:23-54`; `current/01-home-admin.png`.
- The group labelled **Support** holds Chats ("Conversations"), Tickets, Public issues, an action (**New ticket**), **Monitoring**, **Members** and **Settings**. Admin pages sit between the queues and ops at the same weight.
- Projects are listed above the support queues, every one of them (`:168-183`). Each new project pushes Conversations and Tickets down. With the seeded data, Tickets is the 9th link, at y = 506 of 900 px.
- **Impact**: this is the "I'm getting lost" in one picture. Nothing in the sidebar separates _where I work_ from _where I configure_.

### F2. Admin configuration is scattered, and the palette can't find it

- **Monitoring holds admin settings.** `pages/monitoring.vue:27-32` has the tabs **Monitors**, **Pages**, **Alert channels** and **Paging**; the last two are configuration (`:540-700`). Settings doesn't mention them (`pages/settings.vue:13-56`). Click path to change where alerts go: **Monitoring** → **Alert channels** (`current/10-monitoring.png`), not **Settings**, where admins look first.
- **Who can sign up lives on the Members page** (`pages/users.vue:112-115`). The Settings overview row for it leaves Settings for `/users` (`pages/settings/index.vue:71-76`).
- **The palette doesn't index settings.** `default.vue:69-112` offers **Settings** as a single item. Typing "alert channels" answers **No matching data** (`current/19-palette-alert-channels.png`), and so does "reminders" (`current/20-palette-reminders.png`).
- **The Settings overview cries wolf.** 5 of the first 8 rows are orange (`current/13-settings.png`). One of them is **Sign-in: Email and password**, the normal state for most workspaces: it's flagged only because single sign-on isn't set up (`settings/index.vue:52`, `ok: !!providers.value?.oidc`). Real problems drown among non-problems.
- The 17 sections are grouped loosely. **Workspace** mixes branding, outgoing email, sign-in security, bot protection, task reminders and the push relay (`settings.vue:22-31`).

### F3. One concept, several names

| Concept                | Names in use                                                                                                                        | Evidence                                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Support chats          | **Conversations** (sidebar, title), **chats** (Home tiles), **support chats** / **support inbox** (docs), **Support** (popover tab) | `default.vue:33`, `components/home/Team.vue:21-22`, `apps/docs/use/support-inbox.md:1`, `components/ChatWidget.vue:5` |
| Account admin page     | **Members**, yet it lists people outside the team too; "Member" is also a role                                                      | `pages/users.vue:37-39,308`, `shared/utils/roles.ts:17`                                                               |
| The public status page | **Public issues** and **Status and known issues**                                                                                   | `default.vue:39`, `pages/issues/index.vue:70,133`, `components/home/Public.vue:17`                                    |
| Paging                 | tab **Pages** (incidents) next to tab **Paging** (settings)                                                                         | `monitoring.vue:29,31`                                                                                                |
| Connections            | **Integrations**, **Apps**, **API**, **Webhooks**, **GitHub**                                                                       | `settings.vue:39-48`                                                                                                  |
| Home                   | "Home" on the page, "Dashboard" in the browser tab                                                                                  | `pages/index.vue:12`                                                                                                  |

### F4. Duplicate and hidden entry points

- **Notifications**: a sidebar item with a count (`default.vue:16-21`) _and_ a bell with a dot (`components/AppNavbar.vue:39-45`). Both open the same slide-over (`current/02-notifications.png`).
- **Chats**: the sidebar, the Home tiles, and the top-bar chat popover's **Support** tab (`components/chat/InboxPanel.vue`), which only links on to `/conversations`.
- **Direct messages are hidden.** The only path is chat icon → **Team** tab → person. Its badge adds unread support chats and DMs together (`ChatWidget.vue:33`), so you can't tell which one is waiting.
- **New ticket disappears on phones.** The header buttons are `hidden sm:inline-flex` (`Team.vue:73`, `pages/tickets/index.vue:253`, `pages/projects/index.vue:24`). On a phone it's only in the sidebar drawer (`current/17-mobile-home.png`: no button).

### F5. Home shows numbers before work, and the same thing to everyone

- **Evidence**: `components/home/Team.vue:17-26,37-46`; `current/01-home-admin.png`, `current/17-mobile-home.png`.
- On a phone, the alert and five tiles fill the first 540 of 844 px. **Needs you** starts below them.
- **Pages aren't in the queue.** `server/api/me/queue.get.ts:38` only adds the names of monitors that are down. An unacknowledged page _to you_ doesn't appear on Home. Click path today: **Monitoring** → **Pages** → **Acknowledge**.
- **Same Home for every team role.** Admins get no setup checklist, team load or health. Viewers get "Needs you" for work they can't be assigned to.
- **First run**: a new admin sees five zeros, "Nothing is waiting on you. Nice." and "No projects yet", and no hint that email isn't set up (only on the Settings overview).

### F6. Account is one 3,436 px page

- **Evidence**: `pages/account.vue:157-250`; `current/21-account-top.png`. Measured at 1440×900: the page scrolls to 3,436 px (four screens), and **Paging** starts at 1,136 px, below the fold.
- The docs and the server refer to its sections as places: "**Account** > **Paging**" (`apps/docs/use/paging.md`), `/account#paging` in sent messages (`server/utils/pages/delivery.ts:570,651`, `server/utils/pages/telegram.ts:375`).
- The account menu has only Account, Dark mode and Sign out (`default.vue:121-134`).

### F7. Four list/detail patterns and inconsistent headers

| Thing    | Pattern                                  | Evidence                                                                |
| -------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| Chats    | Split view                               | `pages/conversations/index.vue`, `current/07-conversations.png`         |
| Tickets  | List, then a separate page with **Back** | `pages/tickets/[id].vue:258`, `current/06-ticket-detail.png`            |
| Tasks    | Slide-over, or a full page               | `components/project/TaskPanel.vue`, `pages/projects/[key]/[number].vue` |
| Monitors | Rows that expand in place                | `monitoring.vue` `toggleDetail`                                         |

- Agents work chats and tickets the same way, one after another, but use them differently.
- The ticket rail stacks seven cards (`tickets/[id].vue:378-572`). **Delete ticket** sits at the same weight as **Assignee**, and **Paging** is cut off at the bottom of the first screen (`current/06-ticket-detail.png`).
- The primary action sits in the navbar (Tickets), the toolbar (Members, `users.vue:326`), or changes per tab (Monitoring, `:388-389`).

### Reference: what each role sees today

|              | Admin                                                                                                                     | Member                       | Viewer                          | External                                                   | Guest/visitor                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------- | ---------------------------------------------------------- | ---------------------------- |
| Sidebar      | Home, Notifications, My tasks, projects, Conversations, Tickets, Public issues, New ticket, Monitoring, Members, Settings | same minus Members, Settings | as member, read-only            | Home, Notifications, My tickets, Public issues, New ticket | public help page, no sidebar |
| Home         | `HomeTeam`                                                                                                                | `HomeTeam`                   | `HomeTeam` without Up for grabs | `HomeCustomer`                                             | `HomePublic`                 |
| Top-bar chat | Support + Team tabs                                                                                                       | same                         | same                            | Chat with support                                          | floating button              |

People outside the team never see Monitoring, projects or internal notes, and **the proposal keeps that boundary
exactly** (§ 8).

### Side finding (not UX)

- `POST /api/tickets` with an invalid `urgency` (`High`) answers **500**, not 400 (seen while seeding).

## 2. Who uses Tenzi, and for what

| Role                       | Who                  | Jobs to be done                                                                                                                                                    |
| -------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Support agent** (member) | Answers customers    | Answer new chats quickly; work my tickets; pick up unassigned work; hand a problem to engineering; publish a known issue                                           |
| **Engineer** (member)      | Builds and fixes     | See my tasks and what's overdue; triage tickets handed over; respond to a page; check whether a service is down                                                    |
| **Admin / owner**          | Runs the workspace   | Set up (email, sign-in, team, widget, monitors); keep it healthy (failing webhooks, apps, plan); see team load; manage people and access; everything an agent does |
| **Viewer**                 | Manager, stakeholder | See what's going on: queues, projects, status; get mentioned                                                                                                       |
| **External** (customer)    | Has an account       | Report an issue, chat, follow their tickets, check status                                                                                                          |
| **Guest / visitor**        | No account           | Same as external, through the public help page                                                                                                                     |

### Top journeys (measured in § 10)

1. **Agent: answer the next unassigned chat.**
2. **Agent: open a ticket on a customer's behalf.**
3. **Engineer: see what's overdue for me today.**
4. **On-call: acknowledge a page.**
5. **Admin: first run (set up email, invite the team, add a monitor).**
6. **Admin: change where alerts go** (alert channels).
7. **Admin: change who can sign up.**
8. **Anyone: set up personal paging or notifications** (Telegram, push, email).
9. **Anyone: find a setting by name** ("reminders", "two-factor", "Slack").
10. **Team: message a teammate.**

---

## 3. Naming: one name per concept

Apply everywhere: UI labels, page titles, browser titles, palette, notifications text, emails, **and the docs**.
URLs stay as they are (§ 7) unless noted.

| Concept                                                  | Name                                                                                                   | Replaces                                           | Notes                                                                                                                     |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Support chat with someone outside the team               | **Chat** / **Chats**                                                                                   | Conversations, support inbox, Support tab          | Matches what customers see ("Chat with support", "Start a chat") and the Home tiles. Route `/conversations` stays.        |
| Teammate-to-teammate chat                                | **Direct messages**                                                                                    | Team tab                                           | Has its own top-bar icon (§ 4.3)                                                                                          |
| Ticket                                                   | **Ticket**                                                                                             | –                                                  | unchanged                                                                                                                 |
| Ticket visible to everyone                               | **Public issue** (the item)                                                                            | –                                                  | unchanged                                                                                                                 |
| The public page listing service status and public issues | **Status page**; sidebar label for outside people: **Status**                                          | Public issues (as a page), Status and known issues | The team reaches it from Tickets > **Public** view and Monitoring > **View status page**                                  |
| Admin page listing every account                         | **People**                                                                                             | Members                                            | "Member" stays the name of a role only. Route `/users` stays                                                              |
| A paging incident                                        | **Page** (noun stays)                                                                                  | –                                                  | The place is called **Paging**. The admin tab named Paging moves to Settings, so there's no more "Pages" next to "Paging" |
| Paging + monitoring settings                             | **Settings** > **Monitoring & paging** > **Alert channels**, **Paging**                                | Monitoring > Alert channels, Monitoring > Paging   |                                                                                                                           |
| Settings > Integrations                                  | **Launch links**                                                                                       | Integrations                                       | Says what it is: links other apps use to send their users here. The docs section "Integrate your app" keeps its name      |
| Settings > API                                           | **API access**                                                                                         | API                                                |                                                                                                                           |
| Home                                                     | **Home** (also the browser title)                                                                      | Dashboard                                          |                                                                                                                           |
| User menu > Account                                      | **Account**, with sections **Profile**, **Notifications**, **Paging**, **Security**, **Access tokens** | one long page                                      |                                                                                                                           |

---

## 4. Information architecture

### 4.1 Sidebar: team (admin, member, viewer)

```
[Logo] Acme Support
[ Search or jump to…  Ctrl K ] [ + New ▾ ]
  Home                         ← my queue across everything
  Chats              3         ← solid badge = unread; else open count
  Tickets           12         ← open + pending
  My tasks           5
Projects                       (header links to All projects)
  ● Website          3
  ● Mobile app       2
  ● Billing          2
  ● Infrastructure   5         ← at most 6; then "All projects (14)"
  All projects
Operations
  Monitoring    1 down         ← red badge only when something is down
  Paging        1 open         ← solid red badge for unacknowledged pages
─────────────── (pinned to the bottom)
  People                       ← admin only
  Settings                     ← admin only
[Avatar] Jane Mwangi ▾         ← account menu (§ 4.4)
```

- **Primary**: Home, Chats, Tickets, My tasks. They're the queues and come first, in the order of urgency (chats are real time).
- **Secondary**: projects (capped, so the list can't push anything off screen), then Operations.
- **Admin**: People and Settings pinned at the bottom (`mt-auto`), apart from daily work.
- Removed: **Notifications** (top bar), **New ticket** (New menu and headers), **Public issues** (a Tickets view).
- **Viewer**: same tree with no **+ New** items they can't use (Create shows only _Ticket_), and no badges for "unassigned" because they can't take work.
- **Member**: the same, without People and Settings.

**+ New** (a `UDropdownMenu`, also in the palette's Create group):
Ticket (`C` `T`) · Task (`C` `K`, asks for the project; in a project it's that project, as `C` does today) · Project ·
_admin:_ Monitor · Invite people · _staff:_ **Page the team…** (separated, red).

### 4.2 Sidebar: people outside the team

```
Home
My tickets
Status
[ Report an issue ]   (button at the top, primary)
[Avatar] ▾
```

Chat stays the floating or top-bar chat button, as today. Nothing else changes for them. They never see
Operations, People, Settings, projects or the New menu.

### 4.3 Top bar (every page)

```
[≡] Title · count    [view switcher]          [secondary ⋯] [Primary]  [💬 DMs] [🔔 4]
```

- **Notifications: one entry point**, the bell, with the count (not a dot), on every page and on phones. `G` `N` opens it.
- **Direct messages** get their own icon (team only), with a DM-only badge. The popover's Support tab goes away: Chats has the sidebar entry and badge.
- The **live-updates** indicator shows only when it isn't connected ("Reconnecting…").
- **IntegrationsBackLink** stays (it renders only after a launch link).

### 4.4 Account menu (sidebar footer)

```
jane@example.com · Admin
─ Profile
─ Notifications
─ Paging            (team)
─ Security          (password, two-factor, passkeys, signed-in devices)
─ Access tokens     (team)
─ Theme ▸ Light / Dark / System
─ Keyboard shortcuts   ?
─ Help and docs
─ Switch server     (desktop and mobile apps)
─ Sign out
```

Each section is a sub-page of `/account` with a side menu, like Settings: `/account` (Profile), `/account/notifications`,
`/account/paging`, `/account/security`, `/account/tokens`. **`/account#paging` and the other anchors keep working**:
a small client redirect maps `#paging` → `/account/paging`, `#devices` → `/account/security`, etc. (links already sit
in sent emails, Telegram messages and stored notifications; see § 8).

### 4.5 Command palette: the universal way to jump and create

Groups, in this order:

1. **Exact match** (unchanged: `WEB-12`, `#3Z5PD85W` opens on Enter).
2. **Jump to**: every sidebar destination, **every Settings section** ("Settings › Alert channels") and **every Account section** ("Account › Paging"), with keywords so "slack", "telegram", "2fa", "smtp", "captcha" find the right one.
3. **Create**: ticket, task, project, monitor, invite, page the team (as the New menu, by role).
4. **Projects**, then found tickets, tasks and chats (unchanged).

Keyboard: `G` then `H` Home · `C` Chats · `T` Tickets · `M` My tasks · `N` Notifications · `S` Settings (admin);
`?` lists all shortcuts. `J`/`K`/`Enter` work on every list (today only on Home).

### 4.6 Settings: eight groups

Admins only, at `/settings`. Side menu on wide screens, grouped select on phones (as today).

| Group                   | Sections                                                                                 | Change                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Workspace**           | Branding · Email · Push notifications                                                    | Reminders moves to Projects; Sign-in and Bot protection move to Security      |
| **People & access**     | People (→ `/users`) · **Who can sign up** (new page `/settings/sign-up`)                 | Sign-up moves here from the People page, which shows it read-only with a link |
| **Security**            | Sign-in (passwords, single sign-on, two-factor requirement) · Bot protection · Audit log | Regrouped                                                                     |
| **Support**             | AI · Automations                                                                         | AI's features are triage, summaries and writing help on tickets and chats     |
| **Projects**            | Due-date reminders · GitHub                                                              |                                                                               |
| **Monitoring & paging** | **Alert channels** (`/settings/alert-channels`) · **Paging** (`/settings/paging`)        | Moved from Monitoring tabs; components move as they are                       |
| **Integrations**        | Apps · **Launch links** (was Integrations) · Webhooks · **API access**                   | Renamed only; routes stay                                                     |
| **Plan & data**         | Plan (hosted service only) · Export data                                                 |                                                                               |

The **Overview** becomes "setup and health": a **search box** that filters every section; **Needs attention**
first (the rows that aren't OK today: email, failing webhook, app asking for more access, automation errors, GitHub
problem); then the eight groups with one status line each. Moved sections carry a "Was a tab on Monitoring" hint
for two releases. See `prototypes/03-settings.png`.

Project-specific settings (workflow, fields, labels, project GitHub) stay in the project's settings modal.

### 4.7 Monitoring and Paging

- **Monitoring** (`/monitoring`): monitors only: status, history, and "Page the team" on a monitor. Header: **Add monitor** (admin), **View status page**, and a **Alert channels** link to Settings for admins. Each monitor shows where its alerts go.
- **Paging** (`/paging`, new route, reusing `components/paging/PageList.vue` and `Timeline.vue`): open and past pages, **Acknowledge** / **Resolve**, **Page the team**. `/monitoring?tab=pages[&page=N]` redirects there.
- `/monitoring?tab=channels` and `?tab=paging` redirect to the Settings pages (admins), or to Monitoring with a note for others (they can't edit channels today either). Members keep seeing _which_ channels a monitor alerts, on the monitor.

### 4.8 Patterns

**Page header** (a shared `PageHeader` around `UDashboardNavbar` + `UDashboardToolbar`):

| Slot              | Rule                                                                                                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title             | The sidebar label, plus a count when it's a list                                                                                                                              |
| Primary action    | Exactly one, solid, rightmost before the bell. On phones it's icon-only, **never hidden**                                                                                     |
| Secondary actions | Ghost buttons or a `⋯` menu, left of the primary                                                                                                                              |
| Toolbar left      | **Saved views** as tabs: Tickets: Active · Mine · Unassigned · Public · Done; Chats: Open · Mine · Unassigned · Closed (as today); People: Everyone · Team · Outside the team |
| Toolbar right     | Search, then **Filter** (a popover with the rest: assignee, label, visibility, dates), then sort                                                                              |

**List + detail.** One rule per kind of work:

- **Queues worked one after another (Chats, Tickets)**: a split view. The list stays on the left and the selected item opens beside it on wide screens; on phones the item is a full page. `/tickets/:id` keeps working as a full page and for links. See `prototypes/04-tickets.png`.
- **Boards (tasks)**: slide-over, as today, plus the full page for links. Unchanged.
- **Settings-like pages**: a full page with a side menu (Settings, Account).

**Detail pages**: the header holds status, **Assign to me** and a `⋯` menu (Make public, Create task in…, Page the
team, Copy link, Delete). The rail keeps properties only (assignee, urgency, visibility, labels, followers) and
**Linked** (chat, tasks, links). That's one card instead of seven.

**Empty states** (`UEmpty`) say what goes here, how it gets here, and the next action, for example:
Chats: "When someone outside the team starts a chat, it lands here." + **Copy help page link**. Monitoring: "Know
when a service is down before customers tell you." + **Add monitor**. Paging: "Nobody's been paged. Pages come from
monitors and urgent tickets." + **Set up paging** (admin) / **Set up Telegram or ntfy** (Account › Paging).

### 4.9 Phones

- **Bottom tab bar** (team): Home · Chats (badge) · Tickets · Tasks · **More** (opens the sidebar). Outside the team: Home · Tickets · Status · More.
- The top bar keeps the title, the primary action (icon), DMs and the bell.
- The split view collapses to list → full page.
- The desktop and mobile apps (`apps/native`) use the same pages, so they get this for free.

---

## 5. Home: "what needs me now"

One page, same components, sections chosen by role. Order matters: **things on fire, then things that need me,
then things I could pick up, then the rest.** See `prototypes/01-home-agent.png` and `02-home-admin.png`.

| #   | Section                                                                                                                                              | Agent / engineer (member) | Admin | Viewer                                        |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ----- | --------------------------------------------- |
| 0   | Greeting, date, **one line of numbers** (open tickets · unassigned chats · median first reply), **New ticket**                                       | ✓                         | ✓     | ✓ (no button)                                 |
| 1   | **Alerts** (only when not empty): unacknowledged **pages to me or the team** with **Acknowledge**, and **services down**                             | ✓                         | ✓     | ✓ (read only)                                 |
| 2   | **Finish setting up** checklist (email, invite the team, create a project, share the help page, add a monitor, two-factor); hideable; gone when done | –                         | ✓     | –                                             |
| 3   | **Needs you**: one queue across chats, tickets, tasks, mentions and pages, urgent first; filter tabs All · Chats · Tickets · Tasks · Mentions        | ✓                         | ✓     | **For you**: mentions and followed items only |
| 4   | **Up for grabs**: unassigned chats first, then tickets, each with **Take** (assign to me and open)                                                   | ✓                         | ✓     | –                                             |
| 5   | **Team load** (right column): per person, open chats · tickets · overdue tasks; who is on a page                                                     | –                         | ✓     | –                                             |
| 6   | **Workspace health** (right column): the Settings "Needs attention" rows, with **Fix**                                                               | –                         | ✓     | –                                             |
| 7   | **Coming up**: my tasks due within 7 days → My tasks                                                                                                 | ✓                         | ✓     | followed tasks                                |
| 8   | **Waiting on others**: collapsed to one line ("Export broken… and 2 more")                                                                           | ✓                         | ✓     | –                                             |

People outside the team keep `HomeCustomer` (it works) with the new names: "Your chats", **Status**.

**Server changes this needs** (all team-only, checked with `isInternal`/`isStaff`, never returned to people outside
the team): extend `/api/me/queue` with `pages` (unacknowledged pages to me or the team, from the paging tables) and,
for admins, `team` (assigned open counts per person). The setup checklist and health rows reuse the existing
settings endpoints (the Settings overview already fetches them, `settings/index.vue:7-20`), moved into one
`/api/settings/health` call so Home makes one request.

---

## 6. Before and after, by area

| Area                     | Before                                                                                              | After                                                                                          | Size         |
| ------------------------ | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------ |
| Sidebar                  | 3 groups, "Support" holds admin pages; projects above queues; Notifications and New ticket as items | Queues first; capped projects; Operations; admin pinned at the bottom; **+ New**               | M            |
| Top bar                  | Live dot, chat popover (Support + Team), bell with dot                                              | Bell with count, DM icon; live status only on trouble                                          | S            |
| Palette                  | Pages + New ticket/project                                                                          | + every Settings and Account section with keywords, Create group, `G` shortcuts                | S            |
| Home                     | Tiles, then queue; same for all roles; no pages                                                     | Alerts → (admin checklist) → Needs you → Up for grabs (+Take) → Team load / Health → Coming up | M (+ server) |
| Chats (`/conversations`) | "Conversations"                                                                                     | "Chats"; empty state; otherwise unchanged                                                      | S            |
| Tickets                  | Status tabs + 6 filters; separate detail page; 7-card rail                                          | Saved views; Filter popover; split view; header actions; one rail card                         | M–L          |
| Public issues            | Sidebar item (team)                                                                                 | Tickets > **Public** view + **View status page**; "Status" for outside people                  | S            |
| Monitoring               | 4 tabs (2 are admin config)                                                                         | Monitors only; **Paging** is its own page; config moves to Settings                            | M            |
| Members                  | "Members" + sign-up select                                                                          | "People"; sign-up shown read-only with a link to Settings                                      | S            |
| Settings                 | 17 flat sections, overview of 16 rows                                                               | 8 groups, search, Needs attention first; Alert channels, Paging, Who can sign up moved in      | M            |
| Account                  | One page, 8 sections                                                                                | 5 sub-pages + menu entries; old anchors redirect                                               | M            |
| Phones                   | Primary actions hidden; sidebar drawer only                                                         | Bottom tab bar; actions icon-only                                                              | S            |

### What we deliberately don't change

- **URLs**: `/conversations`, `/tickets`, `/tickets/:id`, `/projects/:key[/:number]`, `/my-tasks`, `/issues`, `/users`, `/settings/*`, `/account`, `/monitoring` all keep working. New: `/paging`, `/settings/sign-up`, `/settings/alert-channels`, `/settings/paging`, `/account/{notifications,paging,security,tokens}`. Old query tabs and anchors redirect.
- **Docs file paths and anchors**: titles and UI labels change, files don't (`use/support-inbox.md` stays, titled "Answer chats"). Headings that other pages link to keep their text, or get an explicit `{#old-anchor}`.
- Project views (board, list, calendar, Gantt), the task panel, the composer, the customer chat widget, the public help page, and every individual settings form.
- Home's queue model and `J`/`K` keys, the search engine behind the palette (`usePaletteSearch`), realtime.
- Roles and permissions: no change at all, so `docs/reference/roles.md` only changes names (Members → People).

---

## 7. Phased plan (small PRs, each shippable)

Each PR updates the docs it affects (AGENTS.md) and the e2e test; each is revertible on its own.

| PR                        | Fixes                | Scope                                                                                                                                                                                                                  | Docs                                                                                                       | Risk                                                                                                       |
| ------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **0**                     | –                    | This proposal + dev-only prototypes                                                                                                                                                                                    | –                                                                                                          | none (not in production builds)                                                                            |
| **1. Names**              | F3                   | Conversations → Chats, Members → People, "Public issues"/"Status and known issues" → Status page, Integrations → Launch links, API → API access, browser title Home. Labels, titles, notification text and emails only | every page that names them; `reference/roles.md`                                                           | Low; e2e `support-journey` text                                                                            |
| **2. Shell**              | F1, F2 (palette), F4 | Sidebar regroup, project cap, **+ New**, bell-only notifications (count), DM icon (popover keeps Team only), live dot on trouble, account menu entries, palette (sections, Create, `G` keys)                           | `use/notifications.md` ("in the sidebar"), `use/support-inbox.md` (Team tab), `use/account.md`             | Medium: muscle memory. Mitigation: changelog note, everything also in the palette                          |
| **3. Headers and phones** | F4, F7               | `PageHeader` component; primary actions visible on phones; bottom tab bar                                                                                                                                              | `use/apps.md`                                                                                              | Low                                                                                                        |
| **4. Settings**           | F2                   | 8 groups, search, Needs attention; move **Alert channels**, **Paging** and **Who can sign up** into Settings with redirects                                                                                            | `admin/monitoring.md`, `admin/paging.md`, `admin/sign-up.md`, `admin/members.md`, `admin/invite-people.md` | Medium: links already sent (§ 8)                                                                           |
| **5. Paging page**        | F2, F3               | `/paging` from the Pages tab; Monitoring = monitors; redirects for `?tab=pages&page=`                                                                                                                                  | `use/paging.md`, `admin/paging.md`                                                                         | Medium (same)                                                                                              |
| **6. Account**            | F6                   | Sub-pages; anchor redirects                                                                                                                                                                                            | `use/account.md`, `use/notifications.md`, `use/paging.md`, `admin/two-factor.md`                           | Low                                                                                                        |
| **7. Home v2**            | F5                   | Alerts (pages + monitors), checklist, Needs you filters, Take, team load, health; `/api/me/queue` + `/api/settings/health`                                                                                             | `use/` page for Home (new: "Find what needs you"), sidebar entry                                           | Medium: new server data; internal-only checks + tests                                                      |
| **8. Tickets split view** | F7                   | Extract `TicketDetail` from `pages/tickets/[id].vue`; split view; saved views; Filter popover; consolidated rail and header actions                                                                                    | `use/tickets.md`, `use/public-issues.md`                                                                   | Higher: the biggest refactor; ship behind a per-user "Open tickets beside the list" toggle for one release |
| **9. Empty states**       | F5 (first run)       | One pass over every list                                                                                                                                                                                               | as touched                                                                                                 | Low                                                                                                        |

PRs 1–3 are what fixes "I'm getting lost". 4–6 fix where admins look for things. 7–9 are about speed.

---

## 8. Risks

- **Links already sent out.** Emails, Telegram messages, push and stored notifications contain `/monitoring?tab=pages&page=N` (`server/utils/pages/delivery.ts:339,581`), `/monitoring?tab=channels` (`server/utils/alerts.ts:281`, `server/utils/monitoring.ts:314`), `/monitoring` and `/account#paging` (`delivery.ts:570,651,665,684`, `pages/telegram.ts:375,462`). **They must redirect forever.** Change the server to emit the new URLs in the same PR, and add a test per old URL.
- **People outside the team.** New Home sections (pages, team load, health) and the `/paging` page are internal or staff only on the server, not just hidden in the UI. Add API tests that an external or guest session gets 403 or no such fields, and keep `smoke.mjs` step 5 ("the guest never sees internal notes").
- **Muscle memory.** Moving items annoys current users. Ship 1–2 together with a "What moved" note in the changelog and the in-Settings "Was a tab on Monitoring" hints; the palette finds everything by old names too (keywords: "members", "conversations", "integrations").
- **Docs churn.** Many pages say "**Monitoring** > **Paging**" (grep shows about 20 references). Do the docs in the same PR as each move; `pnpm docs:build` catches dead links but not wrong click paths, so grep for the old labels in each PR.
- **Both runtimes.** Nothing here is runtime-specific; redirects are route middleware, and the server changes are plain queries. Still build Cloudflare once for PR 7.
- **Native apps** use the same pages: test the bottom tab bar in the app's webview (safe-area insets).
- **Over-merging.** Split view for tickets could crowd the reply box on 13" screens; the panel is resizable and `/tickets/:id` stays.

---

## 9. Prototypes

Real Vue pages with Nuxt UI and mock data, in `apps/web/app/design/`:

| Route                 | Shows                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------- |
| `/_design`            | Index                                                                                         |
| `/_design/home-agent` | New shell + Home for an agent (role switcher in the top bar: Admin, Member, Viewer, External) |
| `/_design/home-admin` | Home for an admin: checklist, team load, health                                               |
| `/_design/settings`   | Settings index: 8 groups, search, Needs attention                                             |
| `/_design/tickets`    | List + detail split view, saved views, header actions, compact rail                           |

They're registered by the `pages:extend` hook in `apps/web/nuxt.config.ts` **only** in `nuxt dev` or with
`TENZI_DESIGN=1`. App code never imports them (they live outside `pages/` and `components/`), so a normal
`pnpm build:node` doesn't include them. This was checked on the production build: no `/_design` route and no
prototype strings in `.output`. Screenshots are in `design/ux/prototypes/` (desktop 1440×900 and phone 390×844).

They're for discussion: mock data, links between prototypes only, and not every control works.

| Screenshot                                                                    | What                                                             |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `prototypes/01-home-agent.png`                                                | Shell + Home, member                                             |
| `prototypes/02-home-admin.png`                                                | Home, admin: alerts, checklist, Needs you, team load             |
| `prototypes/03-settings.png`                                                  | Settings overview                                                |
| `prototypes/04-tickets.png`                                                   | Tickets split view                                               |
| `prototypes/05-home-viewer.png`                                               | Home, viewer: For you, read-only alerts                          |
| `prototypes/06-home-external.png`                                             | Sidebar and Home for people outside the team                     |
| `prototypes/07-new-menu.png`                                                  | The **+ New** menu (admin)                                       |
| `prototypes/08-mobile-home-agent.png`, `09-mobile-settings.png`               | Phone: tab bar, icon-only primary action                         |
| `prototypes/10-home-loading.png`, `11-tickets-empty.png`, `12-home-error.png` | Loading (skeletons), empty (one action) and error (retry) states |

To run them: `pnpm dev`, then open `http://localhost:3000/_design`. Or build with `TENZI_DESIGN=1 pnpm build:node`.

Current-state screenshots (`current/`) were taken on a Node build seeded with `scripts/ci/smoke.mjs` plus three
projects, seven tasks, four tickets and three monitors, signed in as the smoke-test admin.

---

## 10. How we check it worked

### Clicks for the top journeys

Counted from Home on desktop. "Palette" = `Ctrl K`, type, `Enter` (counted as 1).

| #   | Journey                         | Today                                                                                 | Proposed                                                       |
| --- | ------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 1   | Answer the next unassigned chat | 3–4: Conversations → Unassigned → chat → Assign to me                                 | **1**: **Take** on Home (assigns and opens)                    |
| 2   | Open a ticket for a customer    | 1 (sidebar New ticket; 2 on phones: menu → New ticket)                                | 1 (**New ticket** on Home/Tickets, also on phones), or `C` `T` |
| 3   | What's overdue for me           | 0 (Home Needs you)                                                                    | 0 (same, plus the Tasks filter)                                |
| 4   | Acknowledge a page              | 3: Monitoring → Pages → Acknowledge (or via the notification)                         | **1**: **Acknowledge** in Home's alerts; 2 via **Paging**      |
| 5   | First run: set up email         | 2, _if_ you find Settings: Settings → Email                                           | **1**: checklist on Home                                       |
| 6   | Change where alerts go          | 2: Monitoring → Alert channels (not where admins look first)                          | 2: Settings → Alert channels, or 1 via the palette ("slack")   |
| 7   | Change who can sign up          | 2: Members → select (Settings links away)                                             | 2: Settings → Who can sign up, or 1 via the palette            |
| 8   | Set up Telegram paging          | 2 + scroll: menu → Account → find Paging                                              | 2: menu → **Paging**, or 1 via the palette                     |
| 9   | Find "reminders"                | 2 + scanning 17 items; the palette finds nothing (`current/20-palette-reminders.png`) | **1** via the palette, or Settings search                      |
| 10  | Message a teammate              | 3: chat icon → Team tab → person                                                      | **2**: DM icon → person                                        |

### Tests

- Update `apps/web/e2e/support-journey.spec.ts` for the new names (it opens `/conversations` and checks the **Settings** link, which stays).
- Add `e2e/navigation.spec.ts`: for each role (admin, member, viewer, external), check which sidebar entries exist, that each opens a page with the expected `h1`, that **+ New** shows the right items, and that the palette finds "Alert channels" and "Account › Paging".
- Add redirect tests for each old URL in § 8.
- Add a phone-viewport project to Playwright for the tab bar and the visible primary actions.
- Ask three people who haven't used Tenzi to do journeys 1, 4, 5, 6 and 9 without help, before and after PR 4, and count wrong turns.

---

## 11. Craft

Every page in this proposal, the prototypes and later PRs is checked against the **craft checklist in
[`DESIGN.md`](../../DESIGN.md#craft-checklist)**. In short: one focal point, hierarchy by weight and colour, compact
density, loading/empty/error states, never colour alone, `tabular-nums`, one accent, quiet borders, no motion on
frequent actions, confirmed destructive actions, visible labels, and 44 px touch targets.

### Focal point per page

| Page       | The one thing it's for                         | Its one accent                            |
| ---------- | ---------------------------------------------- | ----------------------------------------- |
| Home       | What needs me now (alerts, then **Needs you**) | **New ticket**                            |
| Chats      | The conversation in front of me                | **Send**                                  |
| Tickets    | The next ticket to work (list beside detail)   | **New ticket** (list), **Reply** (detail) |
| My tasks   | What's overdue, then due soon                  | – (rows open tasks)                       |
| Project    | The board, in the chosen view                  | **New task**                              |
| Monitoring | What's down                                    | **Add monitor** (admin)                   |
| Paging     | Unacknowledged pages                           | **Acknowledge**                           |
| People     | Who's in, with what role                       | **Invite people**                         |
| Settings   | What needs attention                           | – (each section has its own **Save**)     |
| Account    | My own preferences, one section at a time      | **Save**                                  |

### How the prototypes apply it

- Kinds of thing (chat, ticket, task, mention) are told by **icon**, not by the sky/emerald/violet/amber tints `components/home/Team.vue:51-56` uses today. Colour is left for status, so a red **page** row stands out.
- **Urgent** is a flame icon plus the red edge, not the edge alone. Team load shows "on a page" with an icon; the colour-only presence dots were dropped. Overdue counts have a clock icon.
- The sidebar **+ New** is neutral, so the page's primary button is the only accent. The unread badge on **Chats** says "3 new".
- Loading, empty and error states: add `?state=loading`, `?state=empty` or `?state=error` to `/_design/home-agent`, `/_design/home-admin` and `/_design/tickets`. Loading uses skeleton rows shaped like the content.
- Queue and ticket rows are real buttons with `focus-visible` styles; counts and times use `tabular-nums`.
- No motion on tab switches (`indicator: 'transition-none'`) or the palette (`:transition="false"`); slide-overs keep Nuxt UI's short ease-out; `main.css` already honours `prefers-reduced-motion`.
- Top-bar icon buttons and the tab bar are at least 44 px on phones.

### What the audit found against the checklist (feeds PR 3 and PR 9)

- Colour alone: kind tints on Home (`components/home/Team.vue:51-56`); the urgent edge on queue rows (`Team.vue:135`, an `aria-label` but nothing visible).
- Loading: there's one `USkeleton` in the app (`components/project/TaskDetail.vue:412`). Pages block on `await useFetch`, so first loads are fine, but changing filters keeps the old rows or shows a table spinner (`pages/tickets/index.vue:291`).
- Touch targets: top-bar icon buttons are 32 px (`components/AppNavbar.vue:40`).
- Two accents in view: the solid **New ticket** next to the solid-primary unread badge on **Conversations** (`layouts/default.vue:36`).

## Open questions for review

1. **Chats vs Inbox.** "Inbox" is common in support tools but clashes with Home's "Needs you" (an inbox in all but name). This proposal picks **Chats**. Agree?
2. **Should Paging be its own sidebar entry,** or a filter on Home plus a section on Monitoring? It's rare for small teams. Proposed: show it in the sidebar only once paging has been used (or set up), as with Monitoring's badge.
3. **Tickets split view (PR 8)**: is it worth the refactor, or is a better full page with `J`/`K` next/previous enough?
4. **Project cap of 6**: pinned (user's choice, needs a small preference table), or the most recently opened?
