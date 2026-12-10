import { and, desc, eq, isNull } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Registered accounts, for the admin People page, with suspension and when each was last active in a browser. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { apiUrl } = await githubConfig(event, { decrypt: false })
  const identities = schema.githubAssigneeIdentities
  const rows = await db.select({ user: schema.users, githubLogin: identities.login }).from(schema.users)
    .leftJoin(identities, and(eq(identities.userId, schema.users.id), eq(identities.apiUrl, apiUrl)))
    .where(and(eq(schema.users.isGuest, false), isNull(schema.users.botAppId))).orderBy(desc(schema.users.createdAt))
  const lastActive = await lastActiveFor(rows.map((r) => r.user.id))
  return rows.map(({ user, githubLogin }) => ({
    ...toPublicUser(user),
    displayName: user.displayName,
    createdAt: user.createdAt,
    githubLogin,
    suspendedAt: user.suspendedAt,
    twoFactor: !!user.twoFactorAt,
    /** Signs in with a password, so two-factor sign-in applies (single sign-on accounts use their provider's). */
    hasPassword: !!user.passwordHash,
    lastActiveAt: lastActive.get(user.id) ?? null,
  }))
})
