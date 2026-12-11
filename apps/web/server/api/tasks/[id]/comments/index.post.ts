import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

export const fields = z.object({
  body: z.string().trim().max(10_000).default(''),
  parentId: z.coerce.number().int().positive().optional(),
  mentions: z.array(z.string().max(64)).max(50).default([]),
  /** Also post it on the ticket the task was made from (not for replies inside a thread). */
  toTicket: z.stringbool().default(false),
  /** On the ticket: an internal note (the default) or a reply people outside the team see. */
  ticketAs: z.enum(['note', 'reply']).default('note'),
  /** A reply also goes to the support conversation the ticket came from. */
  toConversation: z.stringbool().default(false),
})

export default defineEventHandler(async (event) => {
  const user = await requireEditor(event)
  const { id } = await getValidatedRouterParams(event, taskParams.parse)
  const task = await loadTask(id)
  const { files, text, form } = await readMultipart(event)
  const parsed = fields.safeParse({
    body: text('body'),
    parentId: text('parentId') || undefined,
    mentions: form.getAll('mentions'),
    toTicket: text('toTicket') || undefined,
    ticketAs: text('ticketAs') || undefined,
    toConversation: text('toConversation') || undefined,
  })
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw createError({ status: 400, message: `Invalid ${issue?.path.join('.') || 'input'}: ${issue?.message ?? 'check the fields'}` })
  }
  const input = parsed.data
  if (!input.body && !files.length) throw createError({ status: 400, message: 'Write a comment or attach a document' })
  // A reply under an internal comment (a note from a ticket) stays internal, so it isn't pushed to GitHub either.
  let internal = false
  if (input.parentId) {
    const parent = await db.query.taskComments.findFirst({ where: and(eq(schema.taskComments.id, input.parentId), eq(schema.taskComments.taskId, id)) })
    if (!parent) throw createError({ status: 400, message: 'The comment you replied to no longer exists' })
    internal = parent.internal
  }
  if (internal) requireApiScope(event, 'notes:write')

  // Posting it on the ticket too: checked before anything is written, so a refusal leaves nothing half done.
  const support = input.toTicket ? await taskSupport(task.ticketId) : null
  const plan = planTaskCommentToTicket({
    toTicket: input.toTicket,
    ticketAs: input.ticketAs,
    toConversation: input.toConversation,
    internal,
    inThread: !!input.parentId,
    hasTicket: !!support,
    hasConversation: !!support?.conversation,
  })
  if (!plan.ok) throw createError({ status: 400, message: plan.message })
  for (const scope of plan.scopes) requireApiScope(event, scope)
  const ticket = plan.ticket ? await db.query.tickets.findFirst({ where: eq(schema.tickets.id, task.ticketId!) }) : undefined

  const [comment] = await db.insert(schema.taskComments).values({ taskId: id, parentId: input.parentId ?? null, authorId: user.id, body: input.body, internal }).returning()
  const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, task.projectId) })
  try {
    await storeAttachments(`projects/${project!.key}/${task.number}/comments/${comment!.id}`, files, { taskCommentId: comment!.id }, user.id)
  } catch (error) {
    await db.delete(schema.taskComments).where(eq(schema.taskComments.id, comment!.id))
    throw error
  }

  const [dto] = await toTaskCommentDTOs([comment!])
  publishTask(event, { type: 'task.comment.created', body: { ...dto!, taskId: id } })

  const ref = `${project!.key}-${task.number}`
  const link = `/projects/${project!.key}/${task.number}#comment-${comment!.id}`
  const people = new Set([...(await members()).map((m) => m.id), ...(await agentUsers('mentionable')).map((m) => m.id)])
  const mentioned = await withoutSuspended(input.mentions.filter((uid) => people.has(uid) && uid !== user.id))
  const firstLine = plainFirstLine(input.body)
  await notify(event, mentioned, { type: 'mention', message: `${user.name} mentioned you on ${ref}`, link, firstLine })
  // Followers (the assignee and creator among them) hear about the comment; people just mentioned already did.
  await notifyTaskFollowers(event, id, user.id, { type: 'comment', message: `${user.name} commented on ${ref}: ${task.title}`, link, firstLine }, mentioned)
  await followTask(event, id, [user.id])

  if (plan.ticket && ticket) {
    // Task followers were told about the task comment just now; the ticket's announcement skips them.
    const told = (await taskFollowers(id)).map((f) => f.id).filter((uid) => uid !== user.id)
    await postTaskCommentToTicket(event, {
      ticket,
      taskComment: comment!,
      author: user,
      internal: plan.ticket.internal,
      toConversation: plan.conversation,
      mentions: input.mentions,
      notified: [...mentioned, ...told],
    })
  }

  // People (not apps, so agents can't set each other off) can start agents by mentioning them, and answer their questions.
  if (!event.context.apiAppId) {
    await startAgentSessions(event, { subject: { type: 'task', id }, userIds: mentioned, trigger: 'mentioned', by: user, prompt: input.body, internal })
    await promptWaitingAgents(event, { type: 'task', id }, user, input.body, mentioned, internal)
  }
  pushComment(event, comment!.id, user.name)
  return dto
})
