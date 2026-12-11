import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const body = z.object({ required: z.boolean() })

/**
 * Admins: require two-factor sign-in for the team. Team members who sign in with a password and haven't set it up are
 * sent to set it up at their next request. The admin turning it on must have it on first.
 */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const { required } = await readValidatedBody(event, body.parse)
  const before = await twoFactorRequired()
  if (required && !before) {
    const me = await db.query.users.findFirst({ where: eq(schema.users.id, admin.id) })
    if (me && requirementApplies(me) && !me.twoFactorAt) {
      throw createError({
        status: 409,
        message: 'Turn on two-factor sign-in for your own account first (Account > Security).',
      })
    }
  }
  await setTwoFactorRequired(required)
  if (before !== required) {
    await audit(
      event,
      'settings.two_factor.updated',
      { type: 'settings', id: 'twoFactor', name: 'Two-factor sign-in' },
      { changed: ['required'], before: { required: before }, after: { required } },
    )
    useLogger('settings').info('two-factor requirement changed', { required, by: admin.id })
  }
  return { required, withoutTwoFactor: await teamWithoutTwoFactor() }
})
