import { and, desc, eq, isNull } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Registered accounts, for the admin Users page. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { apiUrl } = await githubConfig(event, { decrypt: false })
  const identities = schema.githubAssigneeIdentities
  const rows = await db.select({ user: schema.users, githubLogin: identities.login }).from(schema.users)
    .leftJoin(identities, and(eq(identities.userId, schema.users.id), eq(identities.apiUrl, apiUrl)))
    .where(and(eq(schema.users.isGuest, false), isNull(schema.users.botAppId))).orderBy(desc(schema.users.createdAt))
  return rows.map(({ user, githubLogin }) => ({ ...toPublicUser(user), createdAt: user.createdAt, githubLogin }))
})
