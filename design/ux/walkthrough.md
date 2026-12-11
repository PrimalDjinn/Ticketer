# Staging walk-through

The owner's check on staging before packages 1–3 go to `main` (the release gate in `decisions.md`). It complements the
Playwright journey tests (`apps/web/e2e/journeys/*.spec.ts`, `*.managed.ts`), which already count the clicks: here you
check by hand what tests can't judge, at desktop width and at phone width (390 px, and 320 px where it says so).

Tick each box. Note any extra click, wrong turn, or anything that reads wrong, with the role, the width and the page.

## Before you begin

- Accounts on staging: an **admin**, a **member**, a **viewer** and a **customer** (an external account).
- A private window for a **guest** (no account).
- A phone, or the browser's device mode at 390 × 844 and 320 × 640.
- Some real-looking data: a few tickets (one **Urgent**), two chats from the customer, one assigned to the member,
  tasks with and without due dates, a monitor, and an alert channel.
- An old Telegram or email message with a link to `/monitoring?tab=pages&page=…`, or that link copied by hand.

## Every role, every package

- [ ] Light and dark mode, and one non-default accent (**Settings** > **Branding**), look right on Home, Tickets,
      Settings and Paging.
- [ ] Nothing scrolls sideways at 320 px; every main action on a phone is visible and easy to tap.
- [ ] Keyboard only: **Tab** reaches every control with a visible focus ring; `Ctrl K` opens the palette.
- [ ] Old links from sent messages land in the right place for the person opening them.

## Package 1: shell, names and entry points

- [ ] **Admin, desktop.** The sidebar reads Home, Chats, Tickets, My tasks → **Operations** (Monitoring, Paging,
      Status page) → **Projects** → People, Settings and your account at the bottom.
- [ ] Open a ticket and a task: **Tickets** and the project stay highlighted.
- [ ] **Paging** is 1 click from anywhere, with a badge only while a page is unacknowledged.
- [ ] `Ctrl K`, then type "alert channels", "reminders", "slack", "members", "conversations": each finds its page in
      the first results.
- [ ] Message a teammate in 2 clicks: the speech bubble at the top, then the person.
- [ ] The bell is the only way to notifications; its count matches, and **Mark all as read** clears it.
- [ ] **New** offers Ticket, Task, Project, Monitor and Invite people (admin); a member gets Ticket, Task and Project;
      a viewer only Ticket.
- [ ] **Projects**: with more than 6 projects, collapse the group; **All projects** and the project you're in stay.
      Reload: still collapsed. With no projects at all, the group still makes sense.
- [ ] **Member and viewer:** no People or Settings.
- [ ] **Customer:** Home, My tickets and Status only; no projects, monitoring, paging, chats list or other people,
      in the sidebar, the palette or the search results.
- [ ] **Guest:** the public help page; starting a chat and opening a ticket still work.
- [ ] **Phone:** the sidebar opens from the menu button; **New ticket** (or **Report an issue**) is visible at the top.

## Package 2: Settings, Paging, redirects and Account

- [ ] **Admin.** **Settings** opens on the overview: **Needs attention** first (on a fresh staging, email), each
      section's state in words. Nothing that's only optional (no single sign-on, bot protection off, no push relay)
      shows as a problem.
- [ ] Type "slack", "2fa", "smtp" and "heartbeat" in the overview's search: each finds its section.
- [ ] Change an alert channel in 2 clicks: **Settings**, then **Alert channels**. Deleting one asks first and says
      both monitor alerts and urgent-ticket alerts stop.
- [ ] **Paging**: the default view is **Needs acknowledgement**. Acknowledge a page in 2 clicks from anywhere: Paging,
      then **Acknowledge**. Open a timeline, then press **Back**: it closes.
- [ ] **Member and viewer** on Paging: **Where alerts go** lists channel names and types only, never addresses, numbers
      or error text.
- [ ] Set up personal paging in 2 clicks: the account menu, then **Personal paging**.
- [ ] **Account** on a phone: the section menu stays at the top while you scroll, and jumps between distant sections.
- [ ] **People** shows **Sign-up: …**, which opens **Settings** > **Who can sign up**.
- [ ] **Old links**, as admin, member, viewer, customer and guest:
  - [ ] `/monitoring?tab=pages&page=…` opens that page's timeline on **Paging** (team), home (customer) or sign-in
        (guest).
  - [ ] `/monitoring?tab=channels` opens **Settings** > **Alert channels** (admin) or **Where alerts go** (member,
        viewer).
  - [ ] `/monitoring?tab=paging` opens **Settings** > **Paging settings** (admin) or **Paging**.
- [ ] **Managed** (only if staging runs managed): **Plan** comes right after the overview, and **Usage** is 2 clicks
      away.

## Package 3: Home

- [ ] **Member, desktop.** The first thing you see is what needs you: the page alert (when a page waits), then
      **Needs you** beside **Unassigned chats** and **Unassigned tickets**. No tiles of numbers: one line of three
      links.
- [ ] Take the next unassigned chat in 1 click: **Take** on the first row of **Unassigned chats**. The chat opens,
      assigned to you.
- [ ] Take with two people at once (two browsers, same chat): one gets it; the other sees "… took it first" and the
      row goes.
- [ ] Acknowledge a page in 1 click: **Acknowledge** in the alert at the top. The Paging badge drops.
- [ ] **Needs you** is right: a chat whose customer wrote last is there; reply publicly and it moves to **Waiting on
      others** (open it: it starts closed). An internal note doesn't move it.
- [ ] A ticket assigned to you is there while it's Open, even after manually reopening it; an **Urgent** one comes first,
      with the word **Urgent**.
- [ ] A task due today or overdue is there, with its date; one due in 3 days is under **Coming up this week**; one
      without a date is on **My tasks** only.
- [ ] A mention about a ticket already listed marks that row "mentioned you" instead of adding one.
- [ ] Every count is the real total, even when the list shows fewer, and each number is a link to the full list.
- [ ] **Viewer:** **For you** instead of **Needs you**; no **Take** or **Acknowledge** anywhere.
- [ ] **Admin on a brand-new workspace** (or a fresh staging): setup comes first. **Hide** hides it; reload: still
      hidden; **Show setup** at the bottom brings it back. Once there's work, setup is one line below the lists.
- [ ] **Customer:** their Home is as before: their tickets, their chats, **Report an issue**, **Chat with support**,
      **Status**. Nothing of the team.
- [ ] **Phone (390 and 320 px):** the alert, then **Needs you** (3 rows and **Show all**), then **Unassigned chats**
      within the first two screens; **Take** and **Acknowledge** are easy to tap.
- [ ] Turn off the network and open Home (or Try again): **Couldn't load your work**, never "Nothing is waiting on
      you". Turn it back on and select **Try again**.

## When you're done

- [ ] Every box ticked, or a note for each that isn't.
- [ ] File each problem as an issue (role, width, page, what you expected) before releasing to `main`.
