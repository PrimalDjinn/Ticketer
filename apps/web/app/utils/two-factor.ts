/** The `data.code` of an API error (e.g. `reauth_required`, `rate_limited`), if any. */
export function errorCode(error: unknown) {
  const code = (error as { data?: { data?: { code?: unknown } } })?.data?.data?.code
  return typeof code === 'string' ? code : null
}

/** A passkey prompt the person closed or let time out: not worth an error message. */
export function passkeyCancelled(error: unknown) {
  const name = (error as { name?: string; cause?: { name?: string } })?.name
  const cause = (error as { cause?: { name?: string } })?.cause?.name
  return name === 'NotAllowedError' || cause === 'NotAllowedError' || name === 'AbortError'
}

/** What to show when a passkey prompt fails. */
export function passkeyErrorMessage(error: unknown, fallback: string) {
  const name = (error as { name?: string })?.name
  if (name === 'InvalidStateError') return 'This passkey is already registered on your account.'
  if (name === 'SecurityError') return 'Passkeys need a secure address (https) that matches this site.'
  return errorMessage(error, fallback)
}

/** Saves text as a file in the browser. */
export function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
