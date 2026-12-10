import { z } from 'zod'

const body = z.object({
  projectKey: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,9}$/),
  /** Copy the ticket's replies into the task as comments. */
  copyComments: z.boolean().default(false),
  /** With `copyComments`: internal notes come along, marked internal (never pushed to GitHub). */
  includeNotes: z.boolean().default(false),
})

/** Support -> engineering hand-off: a task linked to the ticket, carrying its text and reference (and, if asked, its thread). */
export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event)
  const { id } = await getValidatedRouterParams(event, idParams.parse)
  const input = await readValidatedBody(event, body.parse)
  const ticket = await loadTicketFor(staff, id)
  const project = await loadProject(input.projectKey)

  const title = ticketTitle(ticket).slice(0, 120)
  const description = `${ticket.info}\n\n— From support ticket #${ticket.reference.slice(-8)}`
  const priority = ticket.urgency === 'Emergency' ? 'urgent' : ticket.urgency === 'Urgent' ? 'high' : 'none'
  const task = await createTask(event, staff, project, { title, description, ticketId: ticket.id, priority })
  if (input.copyComments && (await copyTicketToTask(ticket.id, task, project.key, { includeNotes: input.includeNotes }))) {
    const fresh = await taskDTO(task.id)
    publishTask(event, { type: 'task.updated', body: fresh })
    return { ...fresh, projectKey: project.key }
  }
  return { ...task, projectKey: project.key }
})
