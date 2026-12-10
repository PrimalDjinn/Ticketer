import { z } from 'zod'

const body = z.object({ signup: z.enum(SIGNUP_MODES) })

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { signup } = await readValidatedBody(event, body.parse)
  const before = await getSignupMode()
  await setSignupMode(signup)
  if (before !== signup) await audit(event, 'settings.signup.updated', { type: 'settings', id: 'signup', name: 'Who can sign up' }, { changed: ['signup'], before: { signup: before }, after: { signup } })
  useLogger('settings').info('sign-up mode changed', { signup })
  return { signup }
})
