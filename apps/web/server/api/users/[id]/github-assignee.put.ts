import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.string().min(1).max(64) })
const body = z.object({ login: z.string().trim().min(1).max(100).regex(/^[a-z\d][a-z\d_-]*$/i).nullable() })

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, params.parse)
  const { login } = await readValidatedBody(event, body.parse)
  const config = await githubConfig(event, { decrypt: false })
  const identities = schema.githubAssigneeIdentities
  if (login === null) {
    await db.delete(identities).where(and(eq(identities.userId, id), eq(identities.apiUrl, config.apiUrl)))
    return { login: null }
  }

  if (!(await githubAssigneeMember(id))) throw createError({ status: 400, message: 'Only admins and members can be linked to a GitHub account' })
  const account = await githubUserByLogin(config, login).catch((error) => {
    if (error instanceof GithubError && error.status === 404) throw createError({ status: 404, message: 'GitHub account not found' })
    if (error instanceof z.ZodError) throw createError({ status: 400, message: 'Use a GitHub personal account' })
    logGithubError('could not look up GitHub account', error)
    throw createError({ status: 502, message: 'Could not look up the GitHub account' })
  })
  const values = { accountId: account.id, login: account.login }
  try {
    await db.insert(identities).values({ userId: id, apiUrl: config.apiUrl, ...values })
      .onConflictDoUpdate({ target: [identities.userId, identities.apiUrl], set: values })
  } catch (error) {
    const owner = await db.query.githubAssigneeIdentities.findFirst({ where: and(eq(identities.apiUrl, config.apiUrl), eq(identities.accountId, account.id)) })
    if (owner && owner.userId !== id) throw createError({ status: 409, message: 'That GitHub account is already linked to another member' })
    throw error
  }
  return { login: account.login }
})
