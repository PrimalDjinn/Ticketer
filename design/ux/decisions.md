# UX overhaul: decisions after review

One round of convergence between the proposal (`proposal.md`) and the adversarial review (`review.md`). Where they
differ, **this file wins**. `DESIGN.md` still applies to everything.

I checked the review's evidence where I doubted it, and it held:

- Searching a guest's display name finds nothing: the label "Guest xxxxxx" is made up in `server/utils/auth.ts:26`, but the search only matches stored name, display name and email (`server/api/tickets/index.get.ts:46-56`).
- SQLite sorts undated tasks _first_ in `asc(dueDate)`, so they can fill the 40-task cap (`server/api/me/queue.get.ts:27-28`), and Coming up includes every later or undated task (`:102`).
- A page needs a ticket or monitor subject (`server/api/pages/index.post.ts:3-5`).
- Alert channels are readable by the whole team (`server/api/alert-channels/index.get.ts:6`).
- Tickets is `exact: true` in the sidebar (`layouts/default.vue:38`), so a ticket page loses the highlight.
- The ticket page's **Back** always goes to `/tickets`.

**Nothing is contested.** Every point is accepted; the changes below refine details, they don't reject the review.

## The 12 review points

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Accepted with change:** order is Home, Chats, Tickets, My tasks → **Operations** (Monitoring, Paging, **Status page**) → **Projects** → footer (People, Settings, account), as the review says. Tickets loses `exact: true` once the **New ticket** link (`/tickets/new`) leaves the sidebar, which is why `exact` was there. Back is contextual on ticket and task pages (package 4 for tickets; package 1 for the shell's active state).                                                                                                                                                                                        |
| 2   | **Accepted.** Home order: one compact page alert → **Needs you** beside **Unassigned chats** and **Unassigned tickets** (separate lists and links) → one-line setup row for admins (leads only on an empty first-run Home) → Coming up this week, Waiting on others (collapsed). Numbers are links. **Team load dropped**; health stays in Settings. Phones show a 3-row excerpt per queue with **Show all** (`prototypes/08-mobile-home-agent-v2.png`).                                                                                                                                                                            |
| 3   | **Accepted.** Queue rules per kind (§ Package 3), real totals, deduplicated by subject, honest labels (the prototype's "reporter replied" and "waiting 6 min" are gone: the DTO doesn't know them), and a conditional claim for **Take**.                                                                                                                                                                                                                                                                                                                                                                                           |
| 4   | **Accepted with change:** one shared, role-gated **destination catalog** (label, description, route, aliases, old names, role) drives the settings menu, overview, palette and, later, the sidebar. Overview states: **Needs attention** / **Optional** / **Status unknown** (`prototypes/03-settings-v2.png`, `15-settings-search-slack-v2.png`). **Plan & usage** is the first group when managed. Sign-in moves to **People & access**; **GitHub** moves to Integrations, with a link from project settings. The Security group keeps Bot protection and Audit log. The old row "Who can sign up" stays as a shortcut on People. |
| 5   | **Accepted.** **Paging** is always in Operations for the team; the badge counts unacknowledged open pages and hides at zero; held and acknowledged pages show on the page, not in the badge. "Paged you" only where recipient data supports it. **Page the team** stays on tickets and monitors; no global entry (removed from **+ New**). Search names: **Paging**, **Paging settings**, **Personal paging**.                                                                                                                                                                                                                      |
| 6   | **Accepted.** The split view is deferred. Tickets keeps the full-page table and detail, with the improvements in package 4. The `/_design/tickets` prototype is marked "v1, deferred".                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 7   | **Accepted.** Viewers keep **New ticket** (they can open tickets today) but get no Take, Acknowledge or notes. People outside the team keep today's `HomeCustomer` with renamed labels only. Members and viewers keep a **read-only** list of alert channels on **Paging** (they can read them today). Tests cover the UI, the first server-rendered payload, the API and realtime events for each role.                                                                                                                                                                                                                            |
| 8   | **Accepted.** Names: **Chats** (subtitle "Customer chats"), **Direct messages**, **People**, **Operations** (a group label only), **Monitoring**, **Paging**, **Status page** (team) / **Status** (outside the team), **Launch links** ("Sign in from another app"). The type of ticket stays **public issue**. Old names become aliases.                                                                                                                                                                                                                                                                                           |
| 9   | **Accepted.** Projects: alphabetical, collapsible (state remembered per person), at most 6, plus the current project when it isn't among them, and **All projects (n)** always shown. Pins come later and only on request; no ordering by recency.                                                                                                                                                                                                                                                                                                                                                                                  |
| 10  | **Accepted with change:** bottom tabs are a **trial behind a flag** in package 5, on Home and top-level team lists only; **More** replaces the hamburger there, and tabs hide while a composer or keyboard is open. The phone keeps a visible search, labelled creation (icon plus `aria-label` where space is tight), 44 px targets, one retry per failed request and no stale numbers (`prototypes/12-home-error-v2.png`).                                                                                                                                                                                                        |
| 11  | **Accepted.** A team-only **From a ticket** marker and filter in My tasks and project lists, from the existing `TaskDTO.ticketId`; no schema change. The proposal's journey "open a ticket on a customer's behalf" is wrong: today that only works by turning a chat into a ticket. It becomes "open a ticket from a chat". Creating a ticket for someone else is a product decision (below).                                                                                                                                                                                                                                       |
| 12  | **Accepted with change:** each package ships its routes, entry points, redirects, docs and tests together. A link never points at a route from a later package: until package 2, the sidebar **Paging** goes to `/monitoring?tab=pages`. **Account**: an in-page section index plus account-menu entries pointing at anchors (`/account#paging`, which keeps sent links working) instead of sub-pages. No `PageHeader` abstraction. User testing as the review describes (owner to recruit).                                                                                                                                        |

## The 4 questions

1. **Chats vs Inbox: Chats.** Inbox becomes an alias. _Accepted._
2. **Paging in the sidebar: always shown to the team**, badge hidden at zero. _Accepted._
3. **Tickets split view: deferred** in favour of package 4. _Accepted._
4. **Project cap: alphabetical, collapsible, All projects always shown; pins later.** _Accepted._

## Agreed plan

Five packages, in this order. "Clicks" are counted from Home on desktop, palette not counted as discovery. Every
package runs `pnpm typecheck`, `pnpm docs:build`, the e2e suite, and the Node build (plus the Cloudflare build when it
touches the server), and checks the `DESIGN.md` craft list.

### Package 1: shell, names and entry points

- **Scope**
  - Sidebar order and groups (decision 1); projects as decision 9.
  - Names (decision 8) in the UI, page titles, notification and email text.
  - **Bell** is the only notifications entry, with a count; a **Direct messages** icon, and the chat popover keeps direct messages only (team).
  - **+ New** by role: ticket (everyone on the team), task, project (staff), monitor, invite (admin).
  - True active state for nested routes and query views.
  - The destination catalog, feeding the palette with every page and settings section, account sections and aliases.
  - Phone primary actions visible (icon + label).
- **Out**: settings moves, `/paging`, Home, the tickets list, bottom tabs, account restructuring.
- **Routes**: none new. Sidebar **Paging** → `/monitoring?tab=pages`. **Status page** → `/issues`.
- **As built** (the PR for package 1): one small team-only API, `GET /api/me/operations` (monitors down, open unacknowledged pages), for the Operations badges. The account sections got anchors (`#notifications`, `#security`, `#devices`, `#tokens`, `#password`; `#paging` already existed), so the palette can open them. Opening **New** > **Task**, **Monitor** or **Invite people** uses `?new=1` on the existing pages. The integration API's error texts that say "Members" are unchanged (an API contract).
- **Docs**:
  - Notifications and chats: `use/notifications.md`, `use/support-inbox.md` (title "Answer chats").
  - People: `admin/members.md`, `admin/invite-people.md`, `admin/sign-up.md`, `reference/roles.md`.
  - Renames: `admin/integrations.md` (Launch links), `admin/api.md`, `use/public-issues.md`.
  - Entry points: `use/paging.md`, `use/account.md`, `admin/first-admin.md`.
- **Tests**:
  - New `e2e/navigation.spec.ts` per role (admin, member, viewer, external): sidebar entries and order, active state on `/tickets/:id` and `/projects/:key/:n`, **+ New** items, and the palette finding "alert channels", "reminders", "slack", "members" and "conversations".
  - Update `support-journey.spec.ts` for the labels.
- **Acceptance**:

  | Journey                                                 | Clicks                          |
  | ------------------------------------------------------- | ------------------------------- |
  | Find alert channels or reminders                        | Palette, 1 result (today: none) |
  | Reach Paging                                            | 1 (today 2)                     |
  | Message a teammate                                      | 2 (today 3)                     |
  | Is Chats or Tickets still highlighted on a detail page? | Yes                             |
  | External sidebar                                        | Unchanged apart from names      |

- **After the review of PR #104** (request changes, six must-fix):
  1. **Bell count:** loads with the shell. `GET /api/notifications/unread-count` gives the true total; the list stays at 50 and says so.
  2. **Monitoring tabs:** the URL is the only source of the tab. A tab click replaces the URL; old `?tab=pages&page=` links still open the timeline.
  3. **Projects:** **All projects** and the current project stay visible when the list is collapsed. The collapsed state is stored per person.
  4. **Account:** Profile has an anchor (`#profile`) and an older scroll lookup is cancelled by a newer one.
  5. **Role boundaries:** tests now use a guest with a chat, search the team's content from outside it, check the first HTML and payload and the realtime events. Shared state (counts, notifications, projects, chats) is cleared when another account signs in without a reload.
  6. **Touch targets:** 44 px on phones; header actions are icon-only below 360 px (400 px for **Report an issue**).

  Also done: **New task** in the palette's Create group, Notifications moved to Go to, **My tickets** and **Report an issue** for people outside the team, **Open chat** on tickets, **New** documented in `use/projects.md`, a label on the Paging badge, a neutral unread badge, and operations refreshed when the tab is visible again. The review's other suggestions (findings 7 and 8), each assigned to a package:

  | Suggestion                                                                                                                                                         | Package                      |
  | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
  | The palette loads the whole hosted usage summary only to decide whether to list **Plan**: use a cheap flag                                                         | 2 (Plan & usage moves there) |
  | Debounce bursts of page updates before refreshing the Operations badges                                                                                            | 2 (with `/paging`)           |
  | Settings menu driven by the shared destinations catalogue                                                                                                          | 2 (as agreed in decision 4)  |
  | Playwright: create the accounts in a setup fixture instead of depending on the support journey, and make sure `testMatch` can't silently leave out a new spec file | 2 (it adds specs)            |
  | The connection-trouble indicator shouldn't rely on a coloured dot and a tooltip alone                                                                              | 5                            |
  | Bring back the inline `Ctrl K` hint on the search button where there's room                                                                                        | 5                            |

### Package 2: Settings, Paging and redirects, then Account

- **Scope**
  - Settings groups and overview states (decision 4), driven by the catalog.
  - Move **Alert channels** and **Paging settings** to `/settings/alert-channels` and `/settings/paging`.
  - Move **Who can sign up** to `/settings/sign-up`, with a shortcut on People.
  - New `/paging` page (reuses `PageList`/`Timeline`; held, open, acknowledged and resolved states; read-only alert channels for the team).
  - The server emits the new URLs.
  - Then Account: in-page section index plus account-menu entries; all security, devices, tokens and deletion controls kept.
- **Out**: global page creation, Account sub-routes, Home.
- **Redirects** (permanent, client and server, base path kept; tested as each role):

  | Old URL                                 | New URL                                                         |
  | --------------------------------------- | --------------------------------------------------------------- |
  | `/monitoring?tab=pages[&page=pg_…]`     | `/paging[?page=pg_…]`                                           |
  | `/monitoring?tab=channels`              | `/settings/alert-channels` (admin) or `/paging#channels` (team) |
  | `/monitoring?tab=paging`                | `/settings/paging` (admin) or `/paging`                         |
  | `/account#paging` and the other anchors | unchanged                                                       |

- **Docs**: `admin/monitoring.md`, `admin/paging.md`, `use/paging.md`, `admin/sign-up.md`, `admin/members.md`, `admin/github.md`, `guide/managed-mode.md`, `use/account.md`, `use/notifications.md`, `admin/two-factor.md`.
- **Tests**:
  - Each old URL as admin, member, viewer, external and guest.
  - External and guest get 403 from `/api/pages` and `/api/alert-channels`, and see no paging in pages or SSR payloads.
  - Settings overview states for not configured vs failing vs unknown.
  - Paging badge counts only unacknowledged open pages.
- **Acceptance**:

  | Journey                      | Clicks                            |
  | ---------------------------- | --------------------------------- |
  | Change an alert channel      | 2 (Settings → Alert channels)     |
  | Acknowledge a page           | 2 (Paging → Acknowledge; today 3) |
  | Check the plan when managed  | 2                                 |
  | Set up personal paging       | 2 (account menu → Paging)         |
  | Old links from sent messages | Land correctly                    |

- **As built** (the PR for package 2):
  - **Redirects:** `?tab=pages[&page=…]` → `/paging` is a 301. `?tab=channels` and `?tab=paging` depend on the role, so they're 302s: a browser mustn't keep one person's redirect for the next. They're done in the Monitoring page's route middleware, so they apply on the server and in the browser.
  - **Account:** the section index and the account-menu entries are in the same PR. It stayed small.
  - **Alert channels:** deleting one now asks first (it didn't). The list is shared between Settings (editable) and Paging (read-only).
  - **`/api/settings`:** returns `managed`. It's the cheap flag the sidebar and palette use for Plan.
  - **Paging badge:** bursts of updates are debounced (500 ms).
  - **Settings:** a new docs page, `admin/settings.md`, describes the groups, the search and the states.
  - **Playwright:** a `setup` project creates the accounts (`e2e/auth.setup.ts`). Every `*.spec.ts` runs after it.
  - **Plan when managed:** a separate Playwright project (`managed`, `e2e/serve-managed.mjs`) runs a second server in managed mode, on a database whose admin registered before the switch. It checks that Plan comes right after Overview, that an unverified plan needs attention, and that Usage is 2 clicks away.
- **After the review of #105:**
  - **Alert channels:** members and viewers get names, types, on/off, ticket rules and "the last delivery failed", nothing else. Their config isn't decrypted. Stored delivery errors are short and cleaned (`shared/utils/delivery-errors.ts`), for admins too.
  - **Overview states:** a request still loading is **Loading** (a skeleton). Two-factor failing to load makes Sign-in **Status unknown**. Misconfigured single sign-on and an unreadable Telegram token need attention. Every channel off, or webhooks switched off by hand, are **Optional**.
  - **Lists:** Paging and the alert channels tell loading, failed (**Try again**), empty and out of date apart (`useKeptList`).
  - **Timelines:** the open timeline follows `?page=` both ways, and a slower, older answer can't replace a newer one. Page messages link to the ticket or monitor; Telegram adds a **Timeline** button.
  - **Paging:** the default view is **Needs acknowledgement** (open or held, critical first), with **Load more**.
  - **Account on phones:** the section menu is in a toolbar that stays in the header.
  - **Redirects:** the role-dependent 302s send `Cache-Control: private, no-store`.

### Package 3: Home (reduced)

- **Scope**: the Home order in decision 2 (`prototypes/01-home-agent-v2.png`, `02-home-admin-v2.png`, `13-home-admin-first-run-v2.png`). Queue rules:
  - Pages: open, unacknowledged, critical first.
  - Unassigned chats: oldest first.
  - Ticket urgency and task due dates are separate signals.
  - Undated tasks sort last.
  - Coming up covers 7 days only.
  - Deterministic ties.
  - Real totals with filtered links; one row per subject.
  - Refresh on page, task and conversation events and on resync.
- **Take**: a conditional claim (assign only while unassigned and open); a stale claim answers 409 with "Someone else took it" and refreshes. It keeps today's side effects.
- **Viewers**: mentions first, no Take or Acknowledge.
- **Out**: team load, health on Home, ticket reply counts the API doesn't have.
- **Routes**: none. Server: `/api/me/queue` (pages, totals, ordering) and a claim for tickets and conversations.
- **Docs**: new `use/home.md` ("Find what needs you", added to the sidebar) and `use/paging.md` (acknowledging from Home).
- **Tests**:
  - Unit tests for ordering and deduplication.
  - API: the race between two Takes (one wins, one gets 409); external and guest get no `pages` or team data.
  - e2e: the page alert, then Acknowledge; Take, then the chat opens assigned.
- **Acceptance**:

  | Journey                     | Clicks                       |
  | --------------------------- | ---------------------------- |
  | Next unassigned chat        | 1 (Take; today 4)            |
  | Acknowledge a page          | 1                            |
  | Unassigned chats on a phone | Within the first two screens |
  | Brand-new admin             | Sees setup first             |

- **As built** (the PR for package 3):
  - **Needs you**, one row per subject (`docs/use/home.md`):
    - a chat assigned to you, open, whose customer wrote last (reading it or an internal note isn't an answer);
    - a ticket assigned to you, **Open**, regardless of comment history;
    - a task assigned to you, not done, due today or overdue;
    - an unread mention; one about a listed subject marks that row instead.
  - **Order**: Emergency, then Urgent tickets; then longest waiting (a chat since the customer's first unanswered message, a ticket since its latest recorded activity or since it opened, a task since its due date, a mention since it was made); then by key. **Unassigned tickets** use the same urgency tiers, then oldest; **Unassigned chats** are oldest first.
  - **Waiting on others**: Pending tickets and open chats where the team spoke last. So everything assigned to you is in one of the two.
  - **Pages**: the alert shows every unacknowledged page (as the badge counts them): critical first, then personal channel status (sent, pending, held, failed), then the oldest. Down monitors with a page of their own aren't repeated. Pages aren't rows in **Needs you**.
  - **Take**: `POST /api/tickets/:id/take` and `/api/conversations/:id/take`, an update only while unassigned and open; the loser gets a 409 "Sam took it first". Taking your own again answers 200.
  - **Setup**: email and the team are needed; two-factor, a project and a monitor are optional. "Share your help page" is left out: Tenzi can't tell when it's done. Hidden per browser in a cookie, so the server renders it the same.
  - **Numbers**: one line of three links (open tickets, unassigned chats, unassigned tickets). Pending, unread chats and the median first reply went.
  - **Freshness**: realtime for tickets, comments, chats, tasks, pages and notifications, and a poll every minute while visible (monitors have no events).
  - **Customer Home**: unchanged, except that a failed request now says so instead of "No tickets yet".
  - **Playwright**: the e2e server trusts `X-Forwarded-For` (`NUXT_TRUST_PROXY=1`), so specs can act as many visitors without sharing one address's limits.
  - **Review of #106:** SQL window counts and ordering precede the caps; each kind has an independent excerpt. Mentions fold across all sections, can be dismissed or cleared on open, and standalone mentions can be paged. The alert orders by severity and personal channel status before limiting; monitor deduplication covers all open pages. Home uses the account or browser time zone and clears retained data when identity or access changes. Setup only counts active teammates and team invitations, and follows operational work.
  - **Final review of #106:** fold mentions only into the returned section and per-kind excerpts, so mentions on omitted work remain discoverable and pageable. Native Home sends a validated device time zone hint in its query; the account's configured zone still wins and browser SSR still uses the cookie.
  - **Follow-up (outside package 3):** demoting or suspending an assignee can leave work assigned to someone who can no longer act; reopening that work needs a consistent lifecycle rule. Take's conditional assignment is atomic, but its watcher insert, broadcast and agent-session side effects happen afterward; a retry after a partial failure may not repeat those side effects. Consider making the watcher insertion atomic with the claim in a later change.

### Package 4: Tickets (reduced)

- **Scope**:
  - ~~Search finds a guest's display label~~: done in #99.
  - Views: **Active**, **Mine**, **Unassigned**, **Public** and **All**, with the status filter including Resolved and Closed.
  - A visible summary of active filters, with **Clear**.
  - **Back** keeps query, scroll and selection; **Previous**/**Next** follow the filtered order.
  - Compact right column: properties plus linked work; rare actions move to a `⋯` menu.
  - **From a ticket** marker and filter in My tasks and project lists (decision 11).
  - **Requester** (owner decision): the team can open a ticket on someone's behalf. They pick an existing person, or type an email and name to create a contact outside the team, reusing the existing user and guest rules (no new role). The requester gets the usual notifications. People outside the team never see who on the team filed it, unless they already could.
  - "Create ticket" from a chat stays the quick way when the customer is already chatting.
- **Out**: split view and its toggle.
- **Routes**: `/tickets` query parameters only; `/tickets/new` gains a **Requester** field for the team.
- **Docs**: `use/tickets.md`, `use/projects.md`, `use/support-inbox.md`, `reference/roles.md` (who may set a requester).
- **Tests**:
  - API: requester set by staff only (external, guest and viewer get 403 on the field); the requester sees the ticket and its replies but not the internal creator.
  - e2e: Back keeps `?status=Pending&assignee=none` and the scroll position; Previous/Next; the task marker links back to its ticket.
- **Acceptance**:

  | Journey                                      | Clicks                            |
  | -------------------------------------------- | --------------------------------- |
  | Find a guest's ticket by name                | 3 (today: impossible)             |
  | Back to the filtered list                    | 1                                 |
  | Engineer opens the source ticket from a task | 2                                 |
  | Open a ticket for a customer by email        | 1 (+ New → Ticket), then the form |

### Package 5: states and accessibility, as pages are touched

- **Scope**:
  - Skeletons, empty states with one action, errors with one retry.
  - Focus and active states; status in words or icons.
  - `tabular-nums`; 44 px targets; no motion on frequent actions.
  - Checked at 320 and 390 px, on tablets, in dark mode, with another accent, in the native apps and by keyboard.
  - Bottom-tab trial behind a flag (decision 10; confirmed by the owner).
- **Out**: an app-wide header rewrite.
- **Docs**: as pages change; `use/apps.md` if the tabs ship.
- **Tests**:
  - A phone-viewport Playwright project.
  - axe checks on the main pages.
- **Acceptance**: the `DESIGN.md` checklist passes on every page touched.

**Release gate for packages 1–3** (owner decision: no testers available now):

1. **Playwright journey tests per role** (admin, member, viewer, external, guest) that walk each journey in the package's acceptance table and assert its click count, plus that the destination shows what the journey needs. They live in `apps/web/e2e/journeys/*.spec.ts` and run in CI.
2. **A walk-through on staging** by the owner before each release, with `design/ux/walkthrough.md`: each journey by hand, at desktop and phone width, as admin and as someone outside the team. Also old links from sent messages, many projects and no projects, and no optional services.

The real-user test (a new agent, engineer and admin, timed, counting wrong turns) moves to **later**, once there are
people to ask.

## Owner decisions

1. **Opening a ticket on a customer's behalf: yes.** Added to package 4 (requester).
2. **User testing:** replaced by journey tests and a staging walk-through (release gate above); real users later.
3. **Bottom tabs on phones:** a flagged trial in package 5.
4. **`TENZI_DESIGN` in `turbo.json`:** kept.
