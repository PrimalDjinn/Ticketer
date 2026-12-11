/**
 * Choices in the comment and message boxes that stay put between posts and across pages (kept in cookies so the
 * server-rendered page matches): Reply or Internal note (Reply by default), where a ticket comment also goes, and
 * whether a task comment also goes to its ticket (`ticket`) and, as a reply, on to the conversation
 * (`ticketConversation`). Missing keys (cookies saved before they existed) count as ticked.
 */
export function useCommentPrefs() {
  const year = 60 * 60 * 24 * 365
  // Scoped to the site's base path, so sites sharing a host keep their own.
  const path = useSitePaths().cookiePath
  // The cookies keep the project's former name, so people's choices survive the rename.
  const mode = useCookie<'reply' | 'internal'>('ticketer-comment-mode', { default: () => 'reply', maxAge: year, sameSite: 'lax', path })
  const mirror = useCookie<{ conversation: boolean; tasks: boolean; ticket?: boolean; ticketConversation?: boolean }>('ticketer-comment-mirror', {
    default: () => ({ conversation: true, tasks: true, ticket: true, ticketConversation: true }),
    maxAge: year,
    sameSite: 'lax',
    path,
  })
  return { mode, mirror }
}
