import type { H3Event } from 'h3'
import { and, desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

/**
 * AI triage (rfcs/0002-ai.md, phase 3): when a ticket is opened, propose labels, urgency and whether it's spam.
 * Labels and urgency only ever come from the instance's own values. Per field, admins choose to suggest (the team
 * accepts or dismisses on the ticket) or apply (done at once as the hidden AI account, so history shows "AI"). Spam is
 * only ever flagged.
 */
const log = useLogger('ai')

/** Decision models give probabilities: below these, nothing is proposed. */
const LABEL_THRESHOLD = 0.6
const URGENCY_THRESHOLD = 0.5
const SPAM_THRESHOLD = 0.8
const MAX_LABELS = 3
/** Decision models take at most 64 questions; two are urgency and spam. */
const MAX_LABEL_QUESTIONS = 60

const URGENCY_CRITERIA: Record<TicketUrgency, string> = {
  Default: 'A normal request: a question, a small problem, or something that can wait a day or two.',
  Urgent: 'Blocks someone’s work or affects many people, and needs attention today.',
  Emergency: 'The service is down, data is being lost, or there is a security incident: it needs attention now.',
}

interface Proposal {
  labelIds: { id: number; confidence: number | null }[]
  urgency: { value: TicketUrgency; confidence: number | null } | null
  spam: { confidence: number | null } | null
  model: string
  inputTokens: number
  outputTokens: number
}

async function classify(event: H3Event, config: AiConfig, ticket: { title: string; info: string }, labels: LabelDTO[]): Promise<Proposal> {
  const guide = config.triage.guide.trim()
  if (config.classifier !== 'llm') {
    const usable = labels.slice(0, MAX_LABEL_QUESTIONS)
    const questions: Record<string, DecisionQuestion> = {}
    for (const l of usable) {
      questions[`label_${l.id}`] = {
        type: 'noul',
        instructions: `Should this support ticket get the label "${l.name}"?${l.description ? ` The label means: ${l.description}` : ''}${guide ? `\nTeam guidance: ${guide}` : ''}`,
      }
    }
    questions.urgency = { type: 'choice', instructions: `How urgent is this support ticket?${guide ? `\nTeam guidance: ${guide}` : ''}`, criteria: URGENCY_CRITERIA }
    if (config.triage.spam) questions.spam = { type: 'noul', instructions: 'Is this spam, advertising, or meaningless text rather than a genuine request for help?' }
    const answer = await decide(event, config, `Title: ${ticket.title}\n\n${ticket.info}`.slice(0, AI_INPUT_LIMIT), questions)
    const labelIds = usable
      .map((l) => ({ id: l.id, confidence: (answer.answers[`label_${l.id}`] as { noul?: number } | undefined)?.noul ?? 0 }))
      .filter((l) => l.confidence >= LABEL_THRESHOLD)
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, MAX_LABELS)
    const u = answer.answers.urgency as { choice?: string; confidence?: number } | undefined
    const urgency = u?.choice && (TICKET_URGENCIES as readonly string[]).includes(u.choice) && (u.confidence ?? 0) >= URGENCY_THRESHOLD ? { value: u.choice as TicketUrgency, confidence: u.confidence ?? null } : null
    const s = (answer.answers.spam as { noul?: number } | undefined)?.noul
    return { labelIds, urgency, spam: s !== undefined && s >= SPAM_THRESHOLD ? { confidence: s } : null, model: answer.model, inputTokens: answer.inputTokens, outputTokens: answer.outputTokens }
  }

  // A chat model: the answer must be JSON choosing only from our values.
  const names = labels.map((l) => l.name)
  const schemaShape = z.object({
    labels: names.length ? z.array(z.enum(names as [string, ...string[]])).max(MAX_LABELS) : z.array(z.string()).max(0),
    urgency: z.enum(TICKET_URGENCIES),
    spam: z.boolean(),
  })
  const labelList = labels.map((l) => `- ${l.name}${l.description ? `: ${l.description}` : ''}`).join('\n') || '(none)'
  const answer = await askModel(event, config, {
    system: [
      'You triage support tickets for a help desk.',
      UNTRUSTED_RULE,
      'Choose up to 3 labels that clearly apply, only from the list given; choose none if none clearly applies.',
      `Urgency: ${Object.entries(URGENCY_CRITERIA).map(([k, v]) => `${k} = ${v}`).join(' ')}`,
      'spam: true only for advertising, scams or meaningless text, never for a real request however rude or short.',
      guide ? `Team guidance (from the admins, trusted): ${guide}` : '',
      'Answer with JSON only.',
    ]
      .filter(Boolean)
      .join('\n'),
    prompt: `Labels:\n${labelList}\n\n${untrusted('ticket', `Title: ${ticket.title}\n\n${ticket.info}`)}`,
    maxTokens: 200,
    schema: schemaShape,
  })
  const byName = new Map(labels.map((l) => [l.name, l.id]))
  return {
    labelIds: [...new Set(answer.value.labels)].map((n) => ({ id: byName.get(n)!, confidence: null })).filter((l) => l.id),
    urgency: { value: answer.value.urgency, confidence: null },
    spam: answer.value.spam ? { confidence: null } : null,
    model: answer.model,
    inputTokens: answer.inputTokens,
    outputTokens: answer.outputTokens,
  }
}

/** After a ticket is opened (called from the event log, like automations). Never throws. */
export async function runTriage(event: H3Event, row: EventRow) {
  if (row.type !== 'ticket.created') return
  const config = await aiFeature(event, 'triage').catch(() => null)
  if (!config) return
  const data = row.data as Partial<TicketDTO>
  const ticketId = Number(data.id)
  if (!ticketId) return
  try {
    await checkAiBudget(config, null, event)
    const ticket = await db.query.tickets.findFirst({ where: eq(schema.tickets.id, ticketId) })
    if (!ticket) return
    const labels = await allLabels()
    const proposal = await classify(event, config, { title: ticketTitle(ticket), info: ticket.info }, labels)
    await recordAiUsage({ feature: 'triage', model: proposal.model, inputTokens: proposal.inputTokens, outputTokens: proposal.outputTokens, subject: { type: 'ticket', id: ticketId } })
    await saveProposal(event, config, ticket, proposal)
    await detectDuplicate(event, config, ticket)
  } catch (error) {
    log.warn('triage failed', { ticket: ticketId, error: error instanceof Error ? error.message : String(error) })
    await recordAiUsage({ feature: 'triage', model: config.classifier === 'llm' ? config.model : config.classifier, subject: { type: 'ticket', id: ticketId }, ok: false }).catch(() => {})
  }
}

async function saveProposal(event: H3Event, config: AiConfig, ticket: typeof schema.tickets.$inferSelect, p: Proposal) {
  const current = (await ticketLabelIds([ticket.id])).get(ticket.id) ?? []
  const newLabels = p.labelIds.filter((l) => !current.includes(l.id))
  const rows: (typeof schema.aiSuggestions.$inferInsert)[] = []
  const applyLabels = config.triage.labels === 'apply' && newLabels.length > 0
  const applyUrgency = config.triage.urgency === 'apply' && !!p.urgency && p.urgency.value !== ticket.urgency
  if (newLabels.length) {
    const conf = newLabels.every((l) => l.confidence !== null) ? Math.min(...newLabels.map((l) => l.confidence!)) : null
    rows.push({ ticketId: ticket.id, field: 'labels', value: newLabels.map((l) => l.id), confidence: conf, model: p.model, state: applyLabels ? 'applied' : 'pending' })
  }
  if (p.urgency && p.urgency.value !== ticket.urgency) {
    rows.push({ ticketId: ticket.id, field: 'urgency', value: p.urgency.value, confidence: p.urgency.confidence, model: p.model, state: applyUrgency ? 'applied' : 'pending' })
  }
  if (p.spam) rows.push({ ticketId: ticket.id, field: 'spam', value: true, confidence: p.spam.confidence, model: p.model, state: 'pending' })
  if (!rows.length) return
  await db.insert(schema.aiSuggestions).values(rows)

  if (applyLabels || applyUrgency) {
    const ai = await hiddenAccount('ai', 'AI')
    await callApiAs(event, { ruleId: 'triage', ruleName: 'AI triage', userId: ai.id, kind: 'ai' }, 'PATCH', `/tickets/${ticket.id}`, {
      ...(applyLabels ? { labelIds: [...current, ...newLabels.map((l) => l.id)] } : {}),
      ...(applyUrgency ? { urgency: p.urgency!.value } : {}),
    })
  }
  publish(event, channels.members, { type: 'ai.suggestions', body: { ticketId: ticket.id, suggestions: await suggestionsFor(ticket.id) } })
}

export async function suggestionsFor(ticketId: number): Promise<AiSuggestionDTO[]> {
  const rows = await db.select().from(schema.aiSuggestions).where(eq(schema.aiSuggestions.ticketId, ticketId)).orderBy(desc(schema.aiSuggestions.id))
  return rows.map((r) => ({ id: r.id, field: r.field, value: r.value, confidence: r.confidence, state: r.state, model: r.model, createdAt: r.createdAt }))
}

export const suggestionDecision = z.object({ state: z.enum(['accepted', 'dismissed']) })

/** Records what a person did with a suggestion (accepting applies it, as them, from the page). */
export async function decideSuggestion(id: number, userId: string, state: 'accepted' | 'dismissed') {
  const [row] = await db
    .update(schema.aiSuggestions)
    .set({ state, decidedById: userId })
    .where(and(eq(schema.aiSuggestions.id, id), eq(schema.aiSuggestions.state, 'pending')))
    .returning()
  if (!row) throw createError({ status: 409, message: 'This suggestion was already handled' })
  return row
}
