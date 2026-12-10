declare module '#auth-utils' {
  interface User {
    id: string
    name: string
    /** Sessions sealed before profiles lack these three; the session middleware adds them on their first request. */
    username: string | null
    email: string | null
    role: 'admin' | 'member' | 'viewer' | 'external'
    isAdmin: boolean
    isGuest: boolean
    /** Missing on sessions created before roles were split into internal/external; derive with isInternal(). */
    isInternal?: boolean
    avatarUrl: string | null
    suspended: boolean
  }

  /** Server-only part of the sealed session (never sent to the browser by `/api/_auth/session`). */
  interface SecureSessionData {
    /** The `sessions` row of this signed-in browser (server/utils/sessions.ts). Missing on older cookies. */
    sid?: string
  }
}

export {}
