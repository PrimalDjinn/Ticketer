/**
 * What Tenzi keeps of a failed delivery to an alert channel (its `lastError`, shown to admins): short, and without
 * anything that could be private or secret. A receiving service's answer can echo the request (recipients, numbers,
 * tokens), so only a short snippet of it is kept, with addresses, phone numbers, URLs and long tokens replaced.
 */
const MAX = 160

export function deliveryErrorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '')
  const clean = raw
    .replace(/\s+/g, ' ')
    // URLs first: they can hold tokens in their path or query.
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, '[address]')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    // Phone numbers: a + and digits, or long runs of digits with spaces or dashes.
    .replace(/\+?\d[\d ().-]{6,}\d/g, '[number]')
    // Keys and tokens: long runs of letters, digits and token punctuation.
    .replace(/[A-Za-z0-9_\-:]{24,}/g, '[secret]')
    .trim()
  return clean.length > MAX ? `${clean.slice(0, MAX - 1)}…` : clean || 'Unknown error'
}

/** The message for a channel's HTTP answer that wasn't a success: the status, and a short, cleaned snippet. */
export function httpErrorText(status: number, statusText: string, body: string) {
  const snippet = deliveryErrorText(body).slice(0, 80)
  return deliveryErrorText(
    `HTTP ${status}${statusText ? ` ${statusText}` : ''}${snippet && snippet !== 'Unknown error' ? `: ${snippet}` : ''}`,
  )
}
