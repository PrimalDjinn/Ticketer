/**
 * Choices in the comment and message boxes that stay put between posts and across pages (kept in cookies so the
 * server-rendered page matches): Reply or Internal note (Reply by default), and where a ticket comment also goes.
 */
export function useCommentPrefs() {
  const year = 60 * 60 * 24 * 365
  const mode = useCookie<'reply' | 'internal'>('ticketer-comment-mode', { default: () => 'reply', maxAge: year, sameSite: 'lax' })
  const mirror = useCookie<{ conversation: boolean; tasks: boolean }>('ticketer-comment-mirror', {
    default: () => ({ conversation: true, tasks: true }),
    maxAge: year,
    sameSite: 'lax',
  })
  return { mode, mirror }
}
