import { z } from 'zod'

const body = z.object({
  subjectType: z.enum(['ticket', 'monitor']),
  subjectId: z.coerce.number().int().positive(),
  severity: z.enum(PAGE_SEVERITIES),
  reason: z.string().trim().max(300).nullable().default(null),
})

/** **Page the team** about a ticket or a monitor, at the severity chosen. Admins and members. */
export default defineEventHandler(async (event) => {
  const user = await requireEditor(event)
  const input = await readValidatedBody(event, body.parse)
  const actor = { id: user.id, name: displayName(user) }
  const page = await pageTheTeam(event, actor, input)
  return (await toPageDTOs([page]))[0]
})
