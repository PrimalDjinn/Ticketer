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

  interface UserSession {
    /**
     * An admin requires two-factor sign-in for the team and this account hasn't set it up: everything but the setup
     * page is closed until it has. Kept up to date by the session middleware (server/middleware/1.session.ts).
     */
    twoFactorSetup?: boolean
  }

  /** Server-only part of the sealed session (never sent to the browser by `/api/_auth/session`). */
  interface SecureSessionData {
    /** The `sessions` row of this signed-in browser (server/utils/sessions.ts). Missing on older cookies. */
    sid?: string
  }
}

export {}
