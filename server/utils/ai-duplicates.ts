import type { H3Event } from 'h3'
import { and, desc, eq, inArray, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * Duplicate tickets (rfcs/0002-ai.md). When a ticket is opened, AI triage looks for an open ticket about the same
 * problem: a text search finds candidates, then the classifier (Clef, Jev or the writing model) decides.
 *
 * - Suggest: the team sees "Possible duplicate of …" and links or dismisses it.
 * - Reply: when the reporter can see the original (it's public, or theirs), AI also replies with a link and makes them
 *   follow it. They can answer "This is a different problem", which undoes the follow and tells the team.
 *
 * Private tickets are never revealed to people who can't see them.
 */
const log = useLogger('ai')
const THRESHOLD = 0.8
const MAX_CANDIDATES = 12
const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'when', 'have', 'not', 'are', 'was', 'can', 'cannot', 'does', 'doesn', 'your', 'you', 'our', 'but', 'after', 'into', 'there', 'what', 'about', 'please', 'help', 'issue', 'problem'])

type TicketRow = typeof schema.tickets.$inferSelect

/** Open tickets that share words with this one's title, newest first. */
async function candidates(ticket: TicketRow) {
  const words = [...new Set(ticketTitle(ticket).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].filter((w) => !STOP.has(w)).slice(0, 8)
  if (!words.length) return []
  const t = schema.tickets
  const match = or(...words.map((w) => sql`lower(${t.title}) like ${`%${w}%`}`))
  const rows = await db
    .select()
    .from(t)
    .where(and(ne(t.id, ticket.id), inArray(t.status, ['Open', 'Pending']), match))
    .orderBy(desc(t.updatedAt), desc(t.id))
    .limit(MAX_CANDIDATES * 3)
  // Not tickets that are themselves duplicates: point at the original.
  const dupes = rows.length ? await db.select({ id: schema.ticketDuplicates.ticketId }).from(schema.ticketDuplicates).where(and(inArray(schema.ticketDuplicates.ticketId, rows.map((r) => r.id)), eq(schema.ticketDuplicates.state, 'linked'))) : []
  const skip = new Set(dupes.map((d) => d.id))
  // Rank by how many title words they share.
  return rows
    .filter((r) => !skip.has(r.id))
    .map((r) => ({ row: r, score: words.filter((w) => `${ticketTitle(r)} ${r.info}`.toLowerCase().includes(w)).length }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_CANDIDATES)
    .map((c) => c.row)
}

async function decideDuplicate(event: H3Event, config: AiConfig, ticket: TicketRow, options: TicketRow[]) {
  const summary = (t: TicketRow) => `Title: ${ticketTitle(t)}\n${t.info.slice(0, 500)}`
  if (config.classifier !== 'llm') {
    const questions: Record<string, DecisionQuestion> = {}
    for (const o of options) {
      questions[`t${o.id}`] = { type: 'noul', instructions: `Is the new support ticket about the same problem as this existing ticket, so that fixing one fixes the other?\nExisting ticket:\n${summary(o)}` }
    }
    const answer = await decide(event, config, summary(ticket).slice(0, AI_INPUT_LIMIT), questions)
    const best = options
      .map((o) => ({ row: o, p: (answer.answers[`t${o.id}`] as { noul?: number } | undefined)?.noul ?? 0 }))
      .sort((a, b) => b.p - a.p)[0]
    return { match: best && best.p >= THRESHOLD ? best.row : null, confidence: best?.p ?? null, model: answer.model, inputTokens: answer.inputTokens, outputTokens: answer.outputTokens }
  }
  const ids = options.map((o) => `T${o.id}`)
  const answer = await askModel(event, config, {
    system: [
      'You find duplicate support tickets.',
      UNTRUSTED_RULE,
      'Answer with the id of the existing ticket that is clearly about the same problem (fixing one would fix the other), or "none". When unsure, answer "none".',
    ].join('\n'),
    prompt: `Existing tickets:\n${options.map((o) => untrusted('existing', `id: T${o.id}\n${summary(o)}`)).join('\n')}\n\nNew ticket:\n${untrusted('ticket', summary(ticket))}`,
    maxTokens: 30,
    schema: z.object({ duplicateOf: z.enum(['none', ...ids]) }),
  })
  const match = answer.value.duplicateOf === 'none' ? null : (options.find((o) => `T${o.id}` === answer.value.duplicateOf) ?? null)
  return { match, confidence: null, model: answer.model, inputTokens: answer.inputTokens, outputTokens: answer.outputTokens }
}

/** Can this ticket's reporter see `original`? Only then may AI point them to it. */
function reporterCanSee(ticket: TicketRow, original: TicketRow) {
  return original.visibility === 'public' || (!!ticket.creatorId && original.creatorId === ticket.creatorId)
}

/** Part of triage, after a ticket is opened. Never throws. */
export async function detectDuplicate(event: H3Event, config: AiConfig, ticket: TicketRow) {
  if (config.triage.duplicates === 'off') return
  try {
    const options = await candidates(ticket)
    if (!options.length) return
    const result = await decideDuplicate(event, config, ticket, options)
    await recordAiUsage({ feature: 'triage', model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens, subject: { type: 'ticket', id: ticket.id } })
    if (!result.match) return
    const original = result.match
    const reporter = ticket.creatorId ? await db.query.users.findFirst({ where: eq(schema.users.id, ticket.creatorId), columns: { id: true, role: true, isGuest: true } }) : null
    const tell = config.triage.duplicates === 'reply' && !!reporter && reporterCanSee(ticket, original)
    let addedFollow = false
    if (tell) {
      const following = await db.query.ticketWatchers.findFirst({ where: and(eq(schema.ticketWatchers.ticketId, original.id), eq(schema.ticketWatchers.userId, reporter!.id)) })
      if (!following) {
        await watchTicket(original.id, reporter!.id)
        addedFollow = true
      }
    }
    await db
      .insert(schema.ticketDuplicates)
      .values({ ticketId: ticket.id, duplicateOfId: original.id, source: 'ai', state: tell ? 'linked' : 'suggested', confidence: result.confidence, addedFollow })
      .onConflictDoNothing()
    if (tell) {
      const link = original.visibility === 'public' ? `/issues/${original.reference}` : `/tickets/${original.id}`
      const ai = await hiddenAccount('ai', 'AI')
      await callApiAs(event, { ruleId: 'duplicates', ruleName: 'AI triage', userId: ai.id, kind: 'ai' }, 'POST', `/tickets/${ticket.id}/comments`, {
        body: `This looks like the same problem as [${ticketTitle(original).replaceAll(/[[\]]/g, '')}](${link}). You now follow it, so you'll hear about any changes there.\n\nIf yours is a different problem, choose **This is a different problem** at the top of this ticket and the team will look at it separately.`,
        internal: false,
      })
    }
    publish(event, channels.members, { type: 'ticket.duplicates', body: { ticketIds: [ticket.id, original.id] } })
    log.info('duplicate found', { ticket: ticket.id, of: original.id, told: tell, confidence: result.confidence })
  } catch (error) {
    log.warn('duplicate check failed', { ticket: ticket.id, error: error instanceof Error ? error.message : String(error) })
  }
}

// --- reading and deciding --------------------------------------------------------------------------------------------

/** Duplicates around a ticket, as `viewer` may see them. */
export async function duplicatesFor(ticket: TicketRow, viewer: TicketViewer): Promise<TicketDuplicatesDTO> {
  const internal = isInternal(viewer)
  const d = schema.ticketDuplicates
  const [ofRows, byRows] = await Promise.all([
    db.select().from(d).where(and(eq(d.ticketId, ticket.id), ne(d.state, 'rejected'))),
    db.select().from(d).where(and(eq(d.duplicateOfId, ticket.id), eq(d.state, 'linked'))),
  ])
  const ids = [...ofRows.map((r) => r.duplicateOfId), ...byRows.map((r) => r.ticketId)]
  const tickets = ids.length ? new Map((await db.select().from(schema.tickets).where(inArray(schema.tickets.id, ids))).map((t) => [t.id, t])) : new Map<number, TicketRow>()
  const visible = (t: TicketRow) => internal || ticketAccess.see(viewer, t)
  const brief = (t: TicketRow) => ({ id: t.id, reference: t.reference, title: ticketTitle(t), status: t.status, public: t.visibility === 'public', link: !internal && t.visibility === 'public' ? `/issues/${t.reference}` : `/tickets/${t.id}` })
  return {
    duplicateOf: ofRows
      .filter((r) => (internal || r.state === 'linked') && tickets.has(r.duplicateOfId) && visible(tickets.get(r.duplicateOfId)!))
      .map((r) => ({
        id: r.id,
        state: r.state,
        source: r.source,
        confidence: internal ? r.confidence : null,
        ticket: brief(tickets.get(r.duplicateOfId)!),
        canReject: r.state === 'linked' ? internal ? ticketAccess.manage(viewer) : r.source === 'ai' && ticket.creatorId === viewer.id : ticketAccess.manage(viewer),
      })),
    duplicates: byRows.filter((r) => tickets.has(r.ticketId) && visible(tickets.get(r.ticketId)!)).map((r) => brief(tickets.get(r.ticketId)!)),
  }
}

/** Confirm a suggested duplicate (team). */
export async function linkDuplicate(event: H3Event, user: PublicUser, ticket: TicketRow, id: number) {
  const [row] = await db
    .update(schema.ticketDuplicates)
    .set({ state: 'linked', decidedById: user.id })
    .where(and(eq(schema.ticketDuplicates.id, id), eq(schema.ticketDuplicates.ticketId, ticket.id), eq(schema.ticketDuplicates.state, 'suggested')))
    .returning()
  if (!row) throw createError({ status: 409, message: 'This was already decided' })
  publish(event, channels.members, { type: 'ticket.duplicates', body: { ticketIds: [row.ticketId, row.duplicateOfId] } })
}

/** "This is a different problem": the reporter (for AI's own links) or the team. Undoes the follow AI added. */
export async function rejectDuplicate(event: H3Event, user: PublicUser, ticket: TicketRow, id: number) {
  const row = await db.query.ticketDuplicates.findFirst({ where: and(eq(schema.ticketDuplicates.id, id), eq(schema.ticketDuplicates.ticketId, ticket.id)) })
  if (!row || row.state === 'rejected') throw createError({ status: 409, message: 'This was already decided' })
  // The reporter may undo a link AI showed them; never one to a ticket they can't see (that would reveal it exists).
  const original = await db.query.tickets.findFirst({ where: eq(schema.tickets.id, row.duplicateOfId) })
  const isReporter = ticket.creatorId === user.id && row.source === 'ai' && row.state === 'linked' && !!original && ticketAccess.see(user, original)
  if (!isReporter && !ticketAccess.manage(user)) throw createError({ status: 403, message: 'Only the team, or the person who opened this ticket, can change this' })
  await db.update(schema.ticketDuplicates).set({ state: 'rejected', decidedById: user.id }).where(eq(schema.ticketDuplicates.id, id))
  if (row.addedFollow && ticket.creatorId) {
    await db.delete(schema.ticketWatchers).where(and(eq(schema.ticketWatchers.ticketId, row.duplicateOfId), eq(schema.ticketWatchers.userId, ticket.creatorId)))
  }
  if (isReporter && !isInternal(user)) {
    // The team should look at it after all.
    const ai = await hiddenAccount('ai', 'AI')
    await callApiAs(event, { ruleId: 'duplicates', ruleName: 'AI triage', userId: ai.id, kind: 'ai' }, 'POST', `/tickets/${ticket.id}/comments`, {
      body: `${user.name} says this is a different problem from the ticket AI linked. Please take a look.`,
      internal: true,
    })
  }
  publish(event, channels.members, { type: 'ticket.duplicates', body: { ticketIds: [row.ticketId, row.duplicateOfId] } })
}

export const duplicateParams = z.object({ id: z.coerce.number().int().positive(), dupId: z.coerce.number().int().positive() })
