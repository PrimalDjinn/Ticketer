/**
 * What the shell keeps for the signed-in person (counts, lists, cached settings). Shared state outlives a sign-out
 * that doesn't reload the page, so when someone else signs in, the shell forgets the last person's first: nobody sees
 * another account's badges, notifications or projects, even for a moment.
 */
export function useOperationsCounts() {
  return useState<{ down: number; pages: number }>('sidebar-operations', () => ({ down: 0, pages: 0 }))
}

export function clearPersonalState() {
  useNotifications().clear()
  useOperationsCounts().value = { down: 0, pages: 0 }
  useState<ProjectDTO[]>('projects').value = []
  useState<boolean>('projects-loaded').value = false
  useState<unknown[]>('direct-chats').value = []
  useState<string | null>('direct-chats-for').value = null
  useState<ConversationStats>('support-inbox-stats').value = { open: 0, unassigned: 0, mine: 0, unread: 0 }
  clearNuxtData((key) => key === 'settings-plan' || key.startsWith('home-queue'))
}

/** Call from the shell: clears the state when it belongs to another account than the one signed in now. */
export function usePersonalStateOwner() {
  const { user } = useUserSession()
  const owner = useState<string | null>('personal-state-owner', () => null)
  const id = () => (user.value ? `${user.value.id}:${user.value.role}` : null)
  function claim() {
    if (owner.value === id()) return false
    clearPersonalState()
    owner.value = id()
    return true
  }
  return { claim, release: () => (owner.value = null) }
}
