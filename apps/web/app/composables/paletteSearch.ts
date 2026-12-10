import type { CommandPaletteGroup, CommandPaletteItem } from '@nuxt/ui'
import { watchDebounced } from '@vueuse/core'

/** What `/api/tasks/search` returns for each task. */
interface TaskHit {
  id: number
  ref: string
  title: string
  projectKey: string
  number: number
}

interface Hits {
  tickets: TicketDTO[]
  publicIssues: TicketDTO[]
  tasks: TaskHit[]
  conversations: ConversationDTO[]
}

const EMPTY: Hits = { tickets: [], publicIssues: [], tasks: [], conversations: [] }
/** Results per group. */
const LIMIT = 5
/** Shorter search text matches too much to be useful. */
export const PALETTE_MIN_LENGTH = 2
const DEBOUNCE_MS = 200

export type PaletteItem = CommandPaletteItem & { exact?: boolean; status?: TicketStatus }

/**
 * Searches tickets, tasks and support conversations for the command palette as the search text changes.
 * Each person gets only the groups their role can open: the team gets tickets, tasks and conversations; people
 * outside the team get their own tickets and public issues. The server enforces the same rules.
 *
 * Returns `groups` (with `exact` set when one item's reference is exactly the search text, so the caller can put it
 * first) and `loading`.
 */
export function usePaletteSearch(searchTerm: Ref<string>) {
  const { internal } = useAccess()
  const { projects } = useProjects()
  const hits = shallowRef<Hits>(EMPTY)
  /** The search text `hits` belong to. */
  const searched = ref('')
  const loading = ref(false)
  let controller: AbortController | undefined

  function cancel() {
    controller?.abort()
    controller = undefined
  }

  // Every keystroke cancels the request in flight; the debounced watcher below starts the next one.
  watch(searchTerm, (value) => {
    cancel()
    if (value.trim().length < PALETTE_MIN_LENGTH) {
      hits.value = EMPTY
      searched.value = ''
      loading.value = false
    } else {
      loading.value = true
    }
  })
  watchDebounced(searchTerm, (value) => run(value.trim()), { debounce: DEBOUNCE_MS })
  onScopeDispose(cancel)

  async function run(q: string) {
    if (q.length < PALETTE_MIN_LENGTH) return
    cancel()
    const current = new AbortController()
    controller = current
    const signal = current.signal
    const team = internal.value
    // Ticket references are shown as "#01HX…"; the "#" isn't part of the stored reference.
    const ticketQuery = q.replace(/^#/, '')

    const [tickets, publicIssues, tasks, conversations] = await Promise.allSettled([
      $fetch<{ items: TicketDTO[] }>('/api/tickets', { query: { q: ticketQuery, pageSize: LIMIT }, signal }),
      team ? Promise.resolve({ items: [] }) : $fetch<{ items: TicketDTO[] }>('/api/tickets', { query: { q: ticketQuery, pageSize: LIMIT, scope: 'public' }, signal }),
      team ? $fetch<TaskHit[]>('/api/tasks/search', { query: { q }, signal }) : Promise.resolve([]),
      team ? $fetch<ConversationPage>('/api/conversations', { query: { q, status: 'all', limit: LIMIT }, signal }) : Promise.resolve({ items: [] }),
    ])
    if (signal.aborted) return
    const value = <T>(result: PromiseSettledResult<T>, fallback: T) => (result.status === 'fulfilled' ? result.value : fallback)
    const mine = value(tickets, { items: [] }).items
    hits.value = {
      tickets: mine,
      // Their own public tickets are already under "My tickets".
      publicIssues: value(publicIssues, { items: [] }).items.filter((t) => !mine.some((m) => m.id === t.id)),
      tasks: value(tasks, []),
      conversations: value(conversations, { items: [] }).items,
    }
    searched.value = q
    loading.value = false
    controller = undefined
  }

  const groups = computed<(CommandPaletteGroup<PaletteItem> & { exact: boolean })[]>(() => {
    const q = searched.value.toLowerCase()
    const team = internal.value
    const projectName = (key: string) => projects.value.find((p) => p.key === key)?.name ?? key

    const ticketItem = (t: TicketDTO): PaletteItem => ({
      id: `ticket-${t.id}`,
      prefix: `#${shortRef(t.reference)}`,
      label: t.title,
      icon: t.visibility === 'public' ? 'i-lucide-globe' : 'i-lucide-life-buoy',
      to: `/tickets/${t.id}`,
      status: t.status,
      exact: [shortRef(t.reference).toLowerCase(), t.reference.toLowerCase()].includes(q.replace(/^#/, '')),
    })
    const taskItem = (t: TaskHit): PaletteItem => ({
      id: `task-${t.id}`,
      prefix: t.ref,
      label: t.title,
      suffix: projectName(t.projectKey),
      icon: 'i-lucide-square-kanban',
      to: `/projects/${t.projectKey}/${t.number}`,
      exact: t.ref.toLowerCase() === q,
    })
    const conversationItem = (c: ConversationDTO): PaletteItem => ({
      id: `conversation-${c.id}`,
      label: c.customer.name,
      suffix: c.subject ?? (c.status === 'closed' ? 'Closed conversation' : 'Conversation'),
      icon: c.status === 'closed' ? 'i-lucide-message-square-off' : 'i-lucide-message-square',
      to: `/conversations?view=all&c=${c.id}`,
    })

    const list = [
      { id: 'tickets', label: team ? 'Tickets' : 'My tickets', slot: 'ticket', items: hits.value.tickets.map(ticketItem) },
      { id: 'public-issues', label: 'Public issues', slot: 'ticket', items: hits.value.publicIssues.map(ticketItem) },
      { id: 'tasks', label: 'Tasks', items: hits.value.tasks.slice(0, LIMIT).map(taskItem) },
      { id: 'conversations', label: 'Conversations', items: hits.value.conversations.map(conversationItem) },
    ]
    return list
      .filter((g) => g.items.length)
      .map((g) => {
        // An exact reference match goes to the top of its group.
        const items = [...g.items].sort((a, b) => Number(!!b.exact) - Number(!!a.exact))
        return { ...g, items, ignoreFilter: true, exact: !!items[0]?.exact }
      })
  })

  return { groups, loading }
}
