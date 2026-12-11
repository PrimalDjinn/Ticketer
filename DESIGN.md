---
name: Tenzi
description: Support desk, customer chat, projects, monitoring and paging for a team. A work tool, used all day.
stack: Vue / Nuxt 4 + Nuxt UI v4 (no other UI kit, no React)
look: quiet ink. Mostly monochrome, one accent for actions, focus and selection; colour otherwise only for status.
colors:
  primary: cobalt # app.config.ts; workspace branding can swap it for any Tailwind palette at runtime
  neutral: zinc
  success: green # Nuxt UI defaults, darkened for text: success-700, warning-700, error-600, info-600
  warning: yellow
  error: red
  info: blue
  cobalt: { 500: '#297cef', 600: '#0061d8', 400: '#609efa' } # --ui-primary is 600 in light, 400 in dark
text: [text-dimmed, text-muted, text-toned, text-default, text-highlighted] # least to most prominent
background: [bg-default, bg-muted, bg-elevated, bg-accented] # page, sidebar, hover/chip, pressed
border: [border-muted, border-default, border-accented]
radius:
  base: 0.375rem # --ui-radius (buttons, inputs, badges)
  card: 10px # cards, tables, list sections, empty states
  modal: 0.75rem
shadow:
  float: '0 8px 24px -8px rgb(0 0 0 / 0.14), 0 2px 6px -2px rgb(0 0 0 / 0.06)' # menus, popovers, modals only
font:
  sans: Geist # self-hosted by @nuxt/fonts; features ss01, cv11
  mono: Geist Mono # references (#ABC123, WEB-12), keys, code
  display: Instrument Serif # one accent word on public pages only
type-scale: [text-xs 12, text-sm 14 (body), text-base 16, text-lg 18 (.title-section), text-2xl 24 (.title-page)]
density: compact # rows py-2 to py-2.5, navigation text-[13.5px], 16px icons
motion: none on frequent actions; under 200ms ease-out for overlays; honour prefers-reduced-motion
---

# Tenzi design

The contract for UI work: the UX proposal (`design/ux/proposal.md`), its prototypes, and every pull request that
changes a page follow this file. Tokens live in `apps/web/app/assets/css/main.css` and `apps/web/app/app.config.ts`;
change them there, then here.

## Colour

- Use Nuxt UI's semantic colours and classes, never raw palette classes (`text-zinc-500`, `bg-blue-600`) in app pages.
- **One accent per view.** `primary` is for the main action, links, focus and selection. Secondary actions are
  `color="neutral"` (`outline`, `ghost` or `soft`). Headings are neutral (`text-highlighted`).
- **Colour means status** (success, warning, error, info), and never alone: a status always has a label or an icon too.
  Kinds of thing (ticket, chat, task) get icons, not colours. Project colours are the one exception, for identity.
- **Branding.** Admins can change the workspace name, logo and accent (**Settings** > **Branding**). Never hard-code
  the name "Tenzi" or the cobalt values in the UI: use `useSite()` and `primary`.

## Type and hierarchy

Show hierarchy with weight and colour before size: `font-semibold text-highlighted` for titles, `text-default` for
body, `text-muted` for secondary text, `text-dimmed` for metadata and time. Use the type scale above, no other
sizes. Numbers in tables, counters and badges use `tabular-nums`. References use `.ref-chip` or `font-mono`.

## Layout and density

Tenzi is compact, like Linear, not airy like a marketing page. Group things with space first, then add a quiet
`border-default` if you need one. Sidebar on `bg-muted`, pages on `bg-default`, hover on `bg-muted` or `bg-elevated`.

## Components

| Pattern                        | Use                                                                                                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary action (one per view)  | `UButton` (solid, primary). On phones it's icon-only with an `aria-label`; never hide it                                                                                              |
| Secondary action               | `UButton color="neutral" variant="outline"`, or `ghost` in toolbars                                                                                                                   |
| Destructive action             | `UButton color="error"`, label ending in "…" when it confirms first; confirm in a `UModal`                                                                                            |
| Page shell                     | `UDashboardGroup` > `UDashboardSidebar` + `UDashboardPanel` (`layouts/default.vue`)                                                                                                   |
| Page header                    | `UDashboardNavbar` (title, count, secondary actions, primary action) + `UDashboardToolbar` (saved views as `UTabs variant="link"` on the left; search, **Filter**, sort on the right) |
| List section                   | A bordered `rounded-[10px]` section with a header row and `divide-y` rows; each row is one focusable link or button                                                                   |
| Table                          | `UTable` (styled in `app.config.ts`)                                                                                                                                                  |
| Status                         | `.status-pill` (dot + label) or `UBadge variant="subtle"` with a label                                                                                                                |
| Empty state                    | `UEmpty`: what goes here, how it gets here, **one** action                                                                                                                            |
| Loading                        | `USkeleton` shaped like the content; no spinners in lists                                                                                                                             |
| Error in a view                | `UAlert color="error" variant="subtle"` with what happened, what to do and **Try again**                                                                                              |
| Detail beside a list           | A second `UDashboardPanel` (split view), or `USlideover` on boards                                                                                                                    |
| Short task or confirmation     | `UModal`                                                                                                                                                                              |
| Create menu, overflow          | `UDropdownMenu`                                                                                                                                                                       |
| Jump anywhere, create anything | `UDashboardSearch` (the command palette)                                                                                                                                              |
| Feedback after an action       | `useToast()`                                                                                                                                                                          |

## Voice

Match the docs (`AGENTS.md` § How the docs are written) and the existing UI.

- **Sentence case** for every label, button, title and menu item: "New ticket", "Alert channels", not "New Ticket".
- **Actions are a verb and a noun**: "Add monitor", "Invite people", "Copy public link". Not "OK" or "Submit".
- **Speak to the reader** as "you", plainly and briefly. Say "people outside the team", not "end users".
- **Errors** say what happened and what to do: "Couldn't load tickets. Check your connection, then try again."
- **Toasts** name the thing that changed, without "successfully": "Ticket marked resolved", "Assigned to Jane".
- **Empty states** point to one first action.
- One name per concept, everywhere, including the docs (see `design/ux/proposal.md` § 3).

## Craft checklist

Check every page against this before opening a pull request.

- [ ] One focal point, which you can name ("Home: what needs me now").
- [ ] Hierarchy comes from weight and colour; only sizes from the type scale.
- [ ] Compact density, kept the same as the neighbouring pages.
- [ ] Each data view has loading (skeleton), empty (one action) and error (retry) states.
- [ ] Each control has hover, visible focus (`focus-visible`) and disabled states.
- [ ] Status and priority have an icon or label, never colour alone.
- [ ] Numbers use `tabular-nums`.
- [ ] One accent in view; secondary actions neutral; headings neutral.
- [ ] Space before dividers; borders quiet.
- [ ] Motion: none on the palette, tab switches and list navigation; overlays under 200 ms ease-out; `prefers-reduced-motion` honoured (`main.css` does it globally).
- [ ] Destructive actions confirm first. Form errors sit under their field (`UFormField`). Every form field has a visible label; search boxes and message composers may use a placeholder with an `aria-label`.
- [ ] Touch targets are at least 44 px on phones.
- [ ] People outside the team see nothing internal (AGENTS.md).
