import type { H3Event } from 'h3'

/** Runs an OAuth endpoint and answers errors as RFC 6749 asks: `{ error, error_description }`, never cached. */
export async function oauthEndpoint<T>(event: H3Event, run: () => Promise<T>) {
  setHeader(event, 'access-control-allow-origin', '*')
  setHeader(event, 'cache-control', 'no-store')
  try {
    return await run()
  } catch (error) {
    const err = error as { statusCode?: number; data?: { error?: string; error_description?: string }; message?: string }
    setResponseStatus(event, err.statusCode ?? 400)
    // 429 (rate limits) has no RFC 6749 code; `temporarily_unavailable` is the closest, with Retry-After set.
    return { error: err.data?.error ?? (err.statusCode === 429 ? 'temporarily_unavailable' : 'invalid_request'), error_description: err.data?.error_description ?? err.message ?? 'Bad request' }
  }
}
