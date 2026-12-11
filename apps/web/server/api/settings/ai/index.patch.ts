import { z } from 'zod'

const secret = z.string().trim().min(1).max(4000).nullable().optional()
const body = z.object({
  enabled: z.boolean().optional(),
  provider: z.enum(AI_PROVIDERS).optional(),
  model: z.string().trim().max(200).optional(),
  baseUrl: z
    .string()
    .trim()
    .max(500)
    .refine((u) => u === '' || /^https:\/\//.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(u), 'Use an https:// address (or http://localhost for a local model)')
    .optional(),
  cloudflareAccountId: z.string().trim().regex(/^[0-9a-f]{32}$|^$/, 'A Cloudflare account ID is 32 hex characters').optional(),
  classifier: z.enum(AI_CLASSIFIERS).optional(),
  features: z.object({ summaries: z.boolean(), writing: z.boolean(), triage: z.boolean() }).partial().optional(),
  triage: z
    .object({ labels: z.enum(['suggest', 'apply']), urgency: z.enum(['suggest', 'apply']), spam: z.boolean(), duplicates: z.enum(['off', 'suggest', 'reply']), guide: z.string().max(2000) })
    .partial()
    .optional(),
  limits: z.object({ dailyTokens: z.number().int().min(1000).max(1_000_000_000), perPersonDaily: z.number().int().min(1).max(10_000) }).partial().optional(),
  /** A new value sets it, null clears it, absent leaves it. */
  apiKey: secret,
  cloudflareApiToken: secret,
  openrouterApiKey: secret,
})

/** Settings → AI. Admins only. Turning AI on checks the setup first. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const input = await readValidatedBody(event, body.parse)
  const stored = (await getSetting('ai', aiSettingsShape)) ?? aiSettingsShape.parse({})
  // Managed mode: the provider is the hosting service's (unchanged values are fine, so the form can send them back).
  if (await aiProviderManagedBy(event)) {
    const changed = [...AI_PROVIDER_FIELDS.filter((key) => input[key] !== undefined && input[key] !== stored[key]), ...AI_SECRET_FIELDS.filter((key) => input[key] !== undefined)]
    if (changed.length) throw managedSettingError(event, 'The AI provider')
  }
  const next: AiSettings = {
    ...stored,
    ...(input.enabled !== undefined && { enabled: input.enabled }),
    ...(input.provider && { provider: input.provider }),
    ...(input.model !== undefined && { model: input.model }),
    ...(input.baseUrl !== undefined && { baseUrl: input.baseUrl }),
    ...(input.cloudflareAccountId !== undefined && { cloudflareAccountId: input.cloudflareAccountId }),
    ...(input.classifier && { classifier: input.classifier }),
    features: { ...stored.features, ...input.features },
    triage: { ...stored.triage, ...input.triage },
    limits: { ...stored.limits, ...input.limits },
  }
  for (const key of ['apiKey', 'cloudflareApiToken', 'openrouterApiKey'] as const) {
    if (input[key] === null) next[key] = null
    else if (input[key]) next[key] = await encryptSecret(input[key]!)
  }
  await setSetting('ai', next)
  const config = await aiConfig(event)
  const refused = input.enabled && config.problem
  if (refused) await setSetting('ai', { ...next, enabled: false })
  // The rest of the change is kept even when turning AI on is refused, so it's recorded either way.
  const changes = auditChanges(stored, refused ? { ...next, enabled: false } : next)
  if (changes.changed?.length) await audit(event, 'settings.ai.updated', { type: 'settings', id: 'ai', name: 'AI' }, changes)
  if (refused) throw createError({ status: 400, message: `AI can’t be turned on yet: ${config.problem}` })
  useLogger('ai').info('AI settings changed', { enabled: config.enabled, provider: config.provider, model: config.model, classifier: config.classifier, features: config.features })
  return { ok: true }
})
