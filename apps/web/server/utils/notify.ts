import type { H3Event } from 'h3'
import { and, eq, gt, inArray, isNotNull, isNull, like, ne, or } from 'drizzle-orm'
import { db, schema } from 'hub:db'

const log = useLogger('notify')

/** At most one email per person and link in this window, so a lively thread doesn't flood an inbox. */
const EMAIL_QUIET_MS = 10 * 60 * 1000

export function toNotificationDTO(n: typeof schema.notifications.$inferSelect): NotificationDTO {
  return { id: n.id, type: n.type, message: n.message, link: n.link, readAt: n.readAt, createdAt: n.createdAt }
}

/** Whether a person gets notification emails: their choice, else on for people outside the team and off for the team. */
export function wantsEmail(user: { emailNotifications: boolean | null; role: UserRole; isGuest: boolean }) {
  return user.emailNotifications ?? !isInternal(user)
}

/**
 * Stores a notification and delivers it: live to open tabs (realtime), and — for when no tab is open — as a Web Push
 * message to the person's subscribed browsers, as a push to the phones their app registered (server/utils/push/), and,
 * if they want it, by email. Pushes and email run after the response.
 */
export interface NotifyData {
  type: string
  message: string
  link?: string
  /**
   * For phone pushes when admins keep them to headlines (server/utils/push/payload.ts): `message` without the text
   * someone wrote, when it quotes them. Only for pushes; the app and emails show `message`.
   */
  summary?: string
  /** For phone pushes with the first line: the first line of the comment or message, readable by every recipient. */
  firstLine?: string | null
}

export interface NotifyOptions {
  /**
   * Off: no browser or phone push for this one. Pages (utils/pages/) send their own pushes, with Acknowledge, so the
   * in-app notifications that go with them don't push a second time.
   */
  push?: boolean
}

export async function notify(event: H3Event, userIds: string | string[], data: NotifyData, options: NotifyOptions = {}) {
  const ids = [...new Set(Array.isArray(userIds) ? userIds : [userIds])]
  if (!ids.length) return
  const values = ids.map((userId) => ({ userId, type: data.type, message: data.message, link: data.link ?? null }))
  const rows = await inChunks(values, rowsPerInsert(schema.notifications), (part) => db.insert(schema.notifications).values(part).returning())
  for (const row of rows) {
    publish(event, channels.user(row.userId), { type: 'notification', body: toNotificationDTO(row) })
  }
  event.waitUntil(
    deliverAway(event, rows, data, options.push ?? true).catch((error) => log.error('delivery failed', error instanceof Error ? error.message : String(error))),
  )
}

async function deliverAway(event: H3Event, rows: (typeof schema.notifications.$inferSelect)[], data: NotifyData, push: boolean) {
  const userIds = rows.map((r) => r.userId)
  const [subscriptions, people] = await Promise.all([
    push ? db.select().from(schema.pushSubscriptions).where(inList(schema.pushSubscriptions.userId, userIds)) : [],
    db
      .select({ id: schema.users.id, email: schema.users.email, role: schema.users.role, isGuest: schema.users.isGuest, emailNotifications: schema.users.emailNotifications, suspendedAt: schema.users.suspendedAt })
      .from(schema.users)
      .where(inList(schema.users.id, userIds)),
  ])
  // The push sender's contact (VAPID subject). Push messages carry the app path, which the service worker opens within
  // its own scope (the base path); emails carry a full link.
  const origin = siteOrigin(event)
  const appName = brandName(await readBranding(), event)

  // Suspended people can't open what they'd be sent to: they keep the in-app notification only.
  const suspended = new Set(people.filter((p) => p.suspendedAt).map((p) => p.id))

  // The app on phones
  const phones = (push ? pushToDevices : async () => {})(
    event,
    rows.map((row) => ({ id: row.id, userId: row.userId, message: row.message, link: row.link, summary: data.summary, firstLine: data.firstLine })),
    { skipUserIds: suspended },
  ).catch((error) => log.error('phone push failed', error instanceof Error ? error.message : String(error)))

  // Web Push
  const gone: number[] = []
  await Promise.all(
    subscriptions.filter((sub) => !suspended.has(sub.userId)).map(async (sub) => {
      const row = rows.find((r) => r.userId === sub.userId)!
      const result = await sendPush(sub, { title: appName, body: row.message, link: row.link, tag: row.link?.split('#')[0] ?? `n${row.id}` }, { subject: origin })
      if (result === 'gone') gone.push(sub.id)
      else if (result === 'sent') await db.update(schema.pushSubscriptions).set({ lastSentAt: new Date() }).where(eq(schema.pushSubscriptions.id, sub.id))
    }),
  )
  if (gone.length) await db.delete(schema.pushSubscriptions).where(inList(schema.pushSubscriptions.id, gone))
  await phones

  // Email
  for (const row of rows) {
    const person = people.find((p) => p.id === row.userId)
    if (!person?.email || person.isGuest || person.suspendedAt || !wantsEmail(person)) continue
    if (row.link) {
      // Same page, whatever the anchor (each reply links to `#comment-<id>`).
      const page = row.link.split('#')[0]!
      const recent = await db.query.notifications.findFirst({
        where: and(
          eq(schema.notifications.userId, row.userId),
          or(eq(schema.notifications.link, page), like(schema.notifications.link, `${page}#%`)),
          ne(schema.notifications.id, row.id),
          isNotNull(schema.notifications.emailedAt),
          gt(schema.notifications.emailedAt, new Date(Date.now() - EMAIL_QUIET_MS)),
        ),
        columns: { id: true },
      })
      if (recent) continue
    }
    const url = publicUrl(event, row.link ?? '/')
    const sent = await sendMail(event, { to: person.email, subject: row.message.slice(0, 120), ...(await notificationMail(row.message, url, publicUrl(event, '/account'))) }).catch(() => false)
    if (sent) await db.update(schema.notifications).set({ emailedAt: new Date() }).where(eq(schema.notifications.id, row.id))
  }
}

export async function adminIds() {
  const rows = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.role, 'admin'))
  return rows.map((r) => r.id)
}

/** Admins and members: the people who handle tickets and chats. Not the automation and AI accounts. */
export async function staffIds() {
  const rows = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.isGuest, false), inArray(schema.users.role, [...STAFF_ROLES]), isNull(schema.users.botAppId)))
  return rows.map((r) => r.id)
}

/** Urgent and Emergency tickets go to the whole team, not just admins, so someone picks them up quickly. */
export function isUrgent(urgency: TicketUrgency) {
  return urgency === 'Urgent' || urgency === 'Emergency'
}
