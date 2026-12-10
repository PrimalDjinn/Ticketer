import { z } from 'zod'

const body = z.object({ token: z.string().regex(/^[0-9a-f]{64}$/, 'This link is invalid') })

/**
 * Opens the link sent to a new email address: switches the account to it and tells the old address. Works without
 * being signed in (the link may be opened on another device); the session copy updates on the next page load.
 */
export default defineEventHandler(async (event) => {
  const { token } = await readValidatedBody(event, body.parse)
  const user = await confirmEmailChange(event, token)
  await audit(event, 'account.email_changed', { type: 'user', id: user.id, name: displayName(user) }, { changed: ['email'] }, { actor: { type: 'person', id: user.id, name: displayName(user) } })
  return { email: user.email }
})
