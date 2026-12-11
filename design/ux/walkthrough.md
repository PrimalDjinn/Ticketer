# Staging walk-through

Do this on staging before releasing a UX package, at desktop width and at phone width (390 px). It complements
the Playwright journey tests (`apps/web/e2e/journeys-*.spec.ts`); see `decisions.md` § Release gate.

## Before you begin

- An admin account, a member, a viewer, and an external account (a customer) on staging.
- A private window for a guest (no account).

## Every package

- [ ] As admin: each sidebar entry opens the page its name promises; the active entry stays highlighted on detail pages (a ticket, a task).
- [ ] As member and viewer: no **People** or **Settings**; viewer's **+ New** offers only **Ticket**.
- [ ] As external: sidebar is **Home**, **My tickets**, **Status**; nothing about projects, monitoring, paging, chats or other people.
- [ ] As guest: the public help page; starting a chat and opening a ticket still work.
- [ ] `Ctrl K`: type "alert channels", "reminders", "slack", "members", "conversations": each finds its page (admin).
- [ ] Notifications: only the bell, with a count; it opens and **Mark all as read** works.
- [ ] An old link from an email or Telegram message still lands on the right place.
- [ ] Phone: every primary action is visible; the sidebar opens; nothing overflows sideways.
- [ ] Dark mode and a non-default accent (**Settings** > **Branding**) look right.

## Package-specific

Walk the journeys in that package's **Acceptance** table in `decisions.md` and note any extra clicks or wrong turns.
