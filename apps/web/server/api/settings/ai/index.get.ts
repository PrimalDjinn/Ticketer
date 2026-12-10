import { and, count, eq, gte, sql, sum } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Settings → AI. Secrets are never sent back, only whether each is set and where from. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const c = await aiConfig(event)
  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  const month = new Date(today.getTime() - 29 * 86_400_000)
  const usage = async (since: Date) => {
    const rows = await db
      .select({ feature: schema.aiUsage.feature, calls: count(), failed: sum(sql`case when ${schema.aiUsage.ok} then 0 else 1 end`), input: sum(schema.aiUsage.inputTokens), output: sum(schema.aiUsage.outputTokens) })
      .from(schema.aiUsage)
      .where(gte(schema.aiUsage.createdAt, since))
      .groupBy(schema.aiUsage.feature)
    return rows.map((r) => ({ feature: r.feature, calls: r.calls, failed: Number(r.failed ?? 0), tokens: Number(r.input ?? 0) + Number(r.output ?? 0) }))
  }
  const [accepted] = await db.select({ n: count() }).from(schema.aiSuggestions).where(and(eq(schema.aiSuggestions.state, 'accepted'), gte(schema.aiSuggestions.createdAt, month)))
  const [dismissed] = await db.select({ n: count() }).from(schema.aiSuggestions).where(and(eq(schema.aiSuggestions.state, 'dismissed'), gte(schema.aiSuggestions.createdAt, month)))
  const managedBy = await aiProviderManagedBy(event)
  const ent = await entitlements(event)
  return {
    /** Managed mode: who provides AI (null = this workspace chooses), and this month's credits. */
    managed: ent.managed ? { by: managedBy, byoKey: entitlementFeature(ent, 'byoAiKey'), credits: { used: Math.floor((await aiTokensThisMonth()) / AI_TOKENS_PER_CREDIT), max: ent.limits.aiCredits } } : null,
    enabled: c.enabled,
    provider: c.provider,
    model: c.model,
    baseUrl: c.baseUrl,
    cloudflareAccountId: c.cloudflareAccountId,
    classifier: c.classifier,
    features: c.features,
    triage: c.triage,
    limits: c.limits,
    secrets: { apiKey: c.sources.apiKey, cloudflareApiToken: c.sources.cloudflareApiToken, openrouterApiKey: c.sources.openrouterApiKey },
    hasBinding: c.hasBinding,
    defaultModel: DEFAULT_WORKERS_AI_MODEL,
    problem: c.problem,
    usage: { today: await usage(today), month: await usage(month), suggestions: { accepted: accepted?.n ?? 0, dismissed: dismissed?.n ?? 0 } },
  }
})
