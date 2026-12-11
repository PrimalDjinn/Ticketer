/** What a push says: nothing more than this leaves the server (see the web app's push payload rules). */
export interface PushContent {
  /** The workspace's name, or the notification's headline. */
  title: string
  body?: string
  /** The page to open on tap: a path on the server (`/tickets/12#comment-40`). */
  link?: string
  /** The server's address (`https://tickets.example.com/acme`), so an app signed in to several knows which one. */
  server?: string
  /** Pushes with the same tag replace each other on the device. */
  tag?: string
}

export type SendStatus = 'sent' | 'invalid' | 'failed'

export interface SendResult {
  status: SendStatus
  /** A failure worth trying again later (rate limits, server errors, the network). */
  retryable?: boolean
  error?: string
}
