import { z } from 'zod'

const params = z.object({ id: z.string().regex(/^pg_[0-9a-z]{26}$/), action: z.enum(PAGE_ACTIONS) })

/** Acknowledge, resolve, or mark not urgent, from the app. Admins and members. */
export default defineEventHandler(async (event) => {
  const user = await requireEditor(event)
  const { id, action } = await getValidatedRouterParams(event, params.parse)
  const result = await actOnPage(event, id, action, { id: user.id, name: displayName(user) }, 'app')
  if (!result.page) throw createError({ status: 404, message: result.message })
  if (!result.ok) throw createError({ status: 409, message: result.message })
  return (await toPageDTOs([result.page]))[0]
})
