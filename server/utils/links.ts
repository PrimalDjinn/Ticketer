import type { H3Event } from 'h3'
import { and, asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/** Links to things elsewhere on tickets and tasks (rfcs/0001-apps-platform.md, phase 4). Team only. */
export const linkBody = z.object({
  url: z.string().trim().max(2000).url().refine((u) => /^https?:\/\//i.test(u), 'Use an http:// or https:// address'),
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().trim().max(300).optional(),
  /** A short state shown as a badge, such as "Open", "Merged" or "Deployed". */
  status: z.string().trim().max(40).optional(),
  iconUrl: z.string().trim().max(2000).url().refine((u) => u.startsWith('https://'), 'Use an https:// address').optional(),
})

type LinkRow = typeof schema.externalLinks.$inferSelect

export function toLinkDTO(row: LinkRow, appName?: string | null) {
  return { id: row.id, url: row.url, title: row.title, subtitle: row.subtitle, status: row.status, iconUrl: row.iconUrl, app: row.appId ? { id: row.appId, name: appName ?? null } : null, createdAt: row.createdAt, updatedAt: row.updatedAt }
}
export type LinkDTO = ReturnType<typeof toLinkDTO>

/** Adds a link, or updates the one with the same URL on the same ticket or task. */
export async function upsertLink(event: H3Event, subjectType: 'ticket' | 'task', subjectId: number, input: z.output<typeof linkBody>, userId: string) {
  const values = { title: input.title, subtitle: input.subtitle ?? null, status: input.status ?? null, iconUrl: input.iconUrl ?? null }
  const [row] = await db
    .insert(schema.externalLinks)
    .values({ subjectType, subjectId, url: input.url, ...values, appId: (event.context.apiAppId as string | null) ?? null, createdById: userId })
    .onConflictDoUpdate({ target: [schema.externalLinks.subjectType, schema.externalLinks.subjectId, schema.externalLinks.url], set: { ...values, updatedAt: new Date() } })
    .returning()
  return row!
}

export async function linksFor(subjectType: 'ticket' | 'task', subjectId: number) {
  const rows = await db
    .select({ link: schema.externalLinks, appName: schema.apps.name })
    .from(schema.externalLinks)
    .leftJoin(schema.apps, eq(schema.apps.id, schema.externalLinks.appId))
    .where(and(eq(schema.externalLinks.subjectType, subjectType), eq(schema.externalLinks.subjectId, subjectId)))
    .orderBy(asc(schema.externalLinks.createdAt))
  return rows.map((r) => toLinkDTO(r.link, r.appName))
}
