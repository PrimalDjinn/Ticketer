import { z } from 'zod'

/** RFC 7009 token revocation. */
export default defineEventHandler((event) =>
  oauthEndpoint(event, async () => {
    const parsed = z.object({ token: z.string().min(1).max(200) }).safeParse(await readBody(event).catch(() => null))
    if (!parsed.success) throw oauthError(400, 'invalid_request', 'Send the token to revoke')
    await revokeToken(parsed.data.token)
    return {}
  }),
)
