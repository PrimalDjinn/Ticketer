import { z } from 'zod'

const body = z.discriminatedUnion('grant_type', [
  z.object({ grant_type: z.literal('authorization_code'), code: z.string().min(1).max(200), redirect_uri: z.string().min(1).max(2000), client_id: z.string().min(1).max(2000), code_verifier: z.string().min(43).max(128) }),
  z.object({ grant_type: z.literal('refresh_token'), refresh_token: z.string().min(1).max(200), client_id: z.string().max(2000).optional() }),
])

/** OAuth token endpoint (form-encoded or JSON). Public clients with PKCE; no client secrets. */
export default defineEventHandler((event) =>
  oauthEndpoint(event, async () => {
    const parsed = body.safeParse(await readBody(event).catch(() => null))
    if (!parsed.success) throw oauthError(400, parsed.error.issues.some((i) => i.path[0] === 'grant_type') ? 'unsupported_grant_type' : 'invalid_request', parsed.error.issues[0]?.message ?? 'Bad request')
    // Every request per client and address; refused codes and refresh tokens per address, whatever the client says it is.
    const address = clientAddressKey(event)
    const failures = [authLimit('badCredential', address)]
    await refuseWhileLimited(event, failures)
    await limitAttempts(event, [authLimit('oauthToken', `${(await sha256(parsed.data.client_id ?? '')).slice(0, 16)}:${address}`)])
    try {
      return parsed.data.grant_type === 'authorization_code' ? await exchangeCode(parsed.data) : await refreshTokens(parsed.data)
    } catch (error) {
      if ((error as { data?: { error?: string } }).data?.error === 'invalid_grant') await countFailure(event, failures)
      throw error
    }
  }),
)
