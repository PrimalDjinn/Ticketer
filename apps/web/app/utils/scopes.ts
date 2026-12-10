/** How API scopes are shown: as areas with Read and Change (tokens, the OAuth consent page, apps). */
export const SCOPE_GROUPS = [
  { label: 'Tickets', read: 'tickets:read', write: 'tickets:write' },
  { label: 'Internal notes', read: 'notes:read', write: 'notes:write' },
  { label: 'Support chats', read: 'conversations:read', write: 'conversations:write' },
  { label: 'Projects', read: 'projects:read', write: null },
  { label: 'Tasks', read: 'tasks:read', write: 'tasks:write' },
  { label: 'People (names and email addresses)', read: 'people:read', write: null },
] as const

/** "Read tickets", "Change tasks"… */
export function scopeLabel(scope: string) {
  if (scope === NATIVE_APP.scope) return 'Everything you can do (the desktop and mobile app)'
  const group = SCOPE_GROUPS.find((g) => g.read === scope || g.write === scope)
  if (!group) return scope
  const area = group.label.replace(/ \(.*\)$/, '').toLowerCase()
  return `${group.read === scope ? 'Read' : 'Change'} ${area}`
}
