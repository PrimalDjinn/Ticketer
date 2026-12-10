import type { H3Event } from 'h3'
import { asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * Summaries and writing help for the team (rfcs/0002-ai.md, phase 2). Only on request, never sent by themselves.
 * A draft for a public reply never sees internal notes; summaries are for the team and may.
 */

/** The thread as plain text, newest kept when it's long. */
async function threadText(ticket: typeof schema.tickets.$inferSelect, includeNotes: boolean) {
  const comments = await db.select().from(schema.comments).where(eq(schema.comments.ticketId, ticket.id)).orderBy(asc(schema.comments.createdAt), asc(schema.comments.id))
  const people = await namesFor(comments.map((c) => c.authorId))
  const lines = comments
    .filter((c) => includeNotes || !c.internal)
    .map((c) => `${c.authorId ? (people.get(c.authorId) ?? 'Someone') : 'Someone'}${c.internal ? ' (internal note)' : ''}: ${c.body}`)
  let thread = lines.join('\n\n')
  if (thread.length > AI_INPUT_LIMIT) thread = `[…earlier messages left out]\n${thread.slice(-AI_INPUT_LIMIT)}`
  return { thread, count: comments.length, last: comments.at(-1)?.id ?? 0 }
}

/** A ticket's summary, from the cache while the thread hasn't changed. */
export async function summarise(event: H3Event, user: { id: string }, ticket: typeof schema.tickets.$inferSelect, refresh: boolean) {
  const config = await requireAiFeature(event, 'summaries')
  const { thread, count, last } = await threadText(ticket, true)
  const sourceKey = `${count}:${last}:${new Date(ticket.updatedAt ?? ticket.createdAt).getTime()}`
  const cached = await db.query.aiSummaries.findFirst({ where: eq(schema.aiSummaries.ticketId, ticket.id) })
  if (cached && cached.sourceKey === sourceKey && !refresh) return { body: cached.body, createdAt: cached.createdAt, cached: true }
  await checkAiBudget(config, user.id, event)
  const answer = await askModel(event, config, {
    system: [
      'You summarise support tickets for the support team.',
      UNTRUSTED_RULE,
      'Write at most 120 words of Markdown: one line on what the person needs, then short bullets for what has been tried or agreed, and what is still open or the next step. Mention internal notes as such. No greeting, no headings.',
    ].join('\n'),
    prompt: untrusted('ticket', `Title: ${ticketTitle(ticket)}\nStatus: ${ticket.status}, urgency ${ticket.urgency}\n\n${ticket.info}\n\n--- Replies and notes ---\n${thread || '(none yet)'}`),
    maxTokens: 400,
  }).catch(async (error) => {
    await recordAiUsage({ feature: 'summary', model: config.model, userId: user.id, subject: { type: 'ticket', id: ticket.id }, ok: false })
    throw createError({ status: 502, message: `The AI provider didn’t answer: ${error instanceof Error ? error.message : String(error)}` })
  })
  await recordAiUsage({ feature: 'summary', model: answer.model, inputTokens: answer.inputTokens, outputTokens: answer.outputTokens, userId: user.id, subject: { type: 'ticket', id: ticket.id } })
  const row = { ticketId: ticket.id, sourceKey, body: answer.value, model: answer.model, createdAt: new Date() }
  await db.insert(schema.aiSummaries).values(row).onConflictDoUpdate({ target: schema.aiSummaries.ticketId, set: row })
  return { body: answer.value, createdAt: row.createdAt, cached: false }
}

export const WRITING_MODES = ['draft', 'improve', 'shorter', 'friendlier', 'formal', 'fix'] as const
const MODE_INSTRUCTIONS: Record<(typeof WRITING_MODES)[number], string> = {
  draft: 'Write the reply the support person should send next. Be helpful, specific and brief; don’t promise what the thread doesn’t support; leave [placeholders] for facts you don’t have.',
  improve: 'Improve this text: clearer and better organised, same meaning and language, same length or shorter.',
  shorter: 'Make this text shorter while keeping everything important.',
  friendlier: 'Make this text warmer and friendlier, keeping it professional and the same meaning.',
  formal: 'Make this text more formal and polished, same meaning.',
  fix: 'Fix spelling, grammar and punctuation only. Change nothing else.',
}

export const writingBody = z
  .object({
    mode: z.enum(WRITING_MODES),
    ticketId: z.number().int().positive().optional(),
    text: z.string().max(10_000).optional(),
    /** Writing an internal note (may use internal notes) or a reply the reporter sees (may not). */
    internal: z.boolean().default(false),
  })
  .refine((v) => (v.mode === 'draft' ? !!v.ticketId : !!v.text?.trim()), { message: 'A draft needs a ticket; other modes need text' })

export async function write(event: H3Event, user: PublicUser, input: z.output<typeof writingBody>) {
  const config = await requireAiFeature(event, 'writing')
  let context = ''
  if (input.ticketId) {
    const ticket = await loadTicketFor(user, input.ticketId)
    const { thread } = await threadText(ticket, input.internal)
    context = untrusted('ticket', `Title: ${ticketTitle(ticket)}\n\n${ticket.info}\n\n--- Replies${input.internal ? ' and notes' : ''} ---\n${thread || '(none yet)'}`)
  }
  await checkAiBudget(config, user.id, event)
  const answer = await askModel(event, config, {
    system: [
      `You help ${user.name}, on a support team, write ${input.internal ? 'an internal note for colleagues' : 'a reply to the person who asked for help'}.`,
      UNTRUSTED_RULE,
      MODE_INSTRUCTIONS[input.mode],
      'Answer with the text only, in Markdown, in the language of the conversation. No preamble, no quotes around it.',
    ].join('\n'),
    prompt: [context, input.text?.trim() ? untrusted('draft', input.text) : ''].filter(Boolean).join('\n\n'),
    maxTokens: 800,
  }).catch(async (error) => {
    await recordAiUsage({ feature: 'writing', model: config.model, userId: user.id, ok: false })
    throw createError({ status: 502, message: `The AI provider didn’t answer: ${error instanceof Error ? error.message : String(error)}` })
  })
  await recordAiUsage({ feature: 'writing', model: answer.model, inputTokens: answer.inputTokens, outputTokens: answer.outputTokens, userId: user.id, subject: input.ticketId ? { type: 'ticket', id: input.ticketId } : undefined })
  return { text: answer.value }
}
