/**
 * What a phone push says. Pushes to the app pass through Google or Apple (and the push relay), so they carry as little
 * as possible: the workspace's name, one line about what happened, the page to open, and the server's address. Never
 * other people's email addresses, and never text the person couldn't read in the app: whoever calls `notify` picks
 * the recipients, and only passes a `firstLine` they may all read (internal notes reach the team only).
 *
 * Admins choose how much of what people wrote goes in (Settings > Push notifications):
 *  - `title` (default): the notification's headline only, without quoted text: "Jane replied on #12 “Printer jams”".
 *  - `first_line`: the headline as shown in the app, plus the first line of the reply or message.
 */
import type { PushContent } from '@ticketer/push'

export const PUSH_CONTENT_MODES = ['title', 'first_line'] as const
export type PushContentMode = (typeof PUSH_CONTENT_MODES)[number]

export interface PushNotice {
  id: number
  /** The in-app notification's text. */
  message: string
  link: string | null
  /** The headline without anything people wrote, when `message` quotes them (chat notifications). */
  summary?: string | null
  /** The first line of the comment or message behind the notification. */
  firstLine?: string | null
}

const TITLE_MAX = 80
const BODY_MAX = 240

function cut(text: string, max: number) {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

/**
 * The first line of Markdown someone wrote, as plain text: skips code fences, quotes, blank lines and pictures, and
 * keeps the words of links and emphasis.
 */
export function plainFirstLine(markdown: string | null | undefined, max = 120): string | null {
  if (!markdown) return null
  let fenced = false
  for (const raw of markdown.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('```') || line.startsWith('~~~')) {
      fenced = !fenced
      continue
    }
    if (fenced || !line || line.startsWith('>')) continue
    const text = line
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/^#{1,6}\s+|^[-*+]\s+|^\d+[.)]\s+/, '')
      .replace(/(\*\*|__|~~|\*|_|`)(.+?)\1/g, '$2')
      .trim()
    if (text) return cut(text, max)
  }
  return null
}

/** The push for one notification. `server` is the site's address, so an app signed in to several servers knows which. */
export function pushContent(
  notice: PushNotice,
  options: { mode: PushContentMode; appName: string; server: string },
): PushContent {
  const headline = options.mode === 'title' ? (notice.summary ?? notice.message) : notice.message
  const line = options.mode === 'first_line' && notice.firstLine ? cut(notice.firstLine, BODY_MAX) : null
  return {
    title: cut(options.appName, TITLE_MAX) || 'Ticketer',
    body: line ? `${cut(headline, BODY_MAX)}\n${line}` : cut(headline, BODY_MAX),
    ...(notice.link && { link: notice.link }),
    server: options.server,
    // Replies on the same page replace each other on the phone.
    tag: notice.link?.split('#')[0] ?? `n${notice.id}`,
  }
}
