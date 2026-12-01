export default defineAppConfig({
  ui: {
    colors: {
      primary: 'cobalt',
      neutral: 'zinc',
    },
    // The look (assets/css/main.css): borders rather than rings, quiet headers, dense rows.
    card: {
      slots: { root: 'rounded-[10px]' },
      variants: {
        variant: {
          outline: { root: 'bg-default ring-0 border border-default divide-y divide-default' },
          subtle: { root: 'bg-default ring-0 border border-default divide-y divide-default' },
        },
      },
    },
    table: {
      slots: {
        root: 'rounded-[10px] border border-default',
        thead: 'bg-muted',
        th: 'py-2 text-xs font-medium text-muted',
        td: 'py-2.5 text-sm',
        separator: 'bg-(--ui-border)',
      },
    },
    modal: { slots: { content: 'rounded-xl ring-default shadow-float' } },
    // Empty states: a dashed outline, so "nothing here" doesn't look like a card with content.
    empty: { variants: { variant: { outline: { root: 'rounded-[10px] bg-default ring-0 border border-dashed border-default' } } } },
    dropdownMenu: { slots: { content: 'shadow-float' } },
    popover: { slots: { content: 'shadow-float' } },
    dashboardSidebar: { slots: { header: 'h-14' } },
    dashboardNavbar: { slots: { title: 'font-semibold tracking-[-0.01em]' } },
    navigationMenu: {
      slots: { link: 'py-1.5 text-[13.5px]', linkLeadingIcon: 'size-4' },
    },

    // Markdown in descriptions and comments (<MDC>): Nuxt UI's prose is sized for documentation pages, so tighten it
    // to read like a comment thread.
    prose: {
      p: { base: 'my-2 leading-6' },
      ul: { base: 'my-2 ps-5' },
      ol: { base: 'my-2 ps-5' },
      // Checklist items (- [ ] …) show their checkbox instead of a bullet.
      li: { base: 'my-0.5 ps-1 leading-6 has-[>input]:list-none [&>input]:me-1.5 [&>ol]:my-0 [&>ul]:my-0' },
      h1: { slots: { base: 'mt-4 mb-2 text-lg font-semibold' } },
      h2: { slots: { base: 'mt-4 mb-2 text-base font-semibold' } },
      h3: { slots: { base: 'mt-3 mb-1.5 text-sm font-semibold' } },
      h4: { slots: { base: 'mt-3 mb-1.5 text-sm font-semibold' } },
      blockquote: { base: 'my-2 not-italic text-muted' },
      hr: { base: 'my-4' },
      pre: { slots: { root: 'my-2' } },
      table: { slots: { root: 'my-2' } },
    },
  },
})
