import type { H3Event } from 'h3'
import { eq } from 'drizzle-orm'
import { deriveSecret } from 'nuxt/server'
import { db, schema } from 'hub:db'

/**
 * Short-lived download links for attachments, for the phone apps: a phone opens files in the system browser or viewer,
 * which has neither the app's token nor a session. The link carries `t=<userId>.<expiry>.<signature>`, an HMAC over
 * the file id, the person and the expiry under a key derived from the app secret, and the file route checks access as
 * that person. Stateless, so it works across Workers isolates.
 */
export const FILE_LINK_TTL_MS = 5 * 60_000

let linkKey: Promise<CryptoKey> | undefined

function key() {
  // The label keeps the project's former name: changing it would change the derived key.
  linkKey ??= deriveSecret('ticketer:file-link').then((hex) => {
    const raw = new Uint8Array(hex.match(/../g)!.map((byte) => parseInt(byte, 16)))
    return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
  })
  return linkKey.catch((error) => {
    linkKey = undefined
    throw error
  })
}

const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const decode = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

const message = (fileId: number, userId: string, expiry: number) =>
  new TextEncoder().encode(`file:${fileId}.${userId}.${expiry}`)

export async function signFileLink(fileId: number, userId: string, now = Date.now()) {
  const expiry = now + FILE_LINK_TTL_MS
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await key(), message(fileId, userId, expiry)))
  return `${userId}.${expiry}.${encode(signature)}`
}

/** The person a link was signed for, if it is genuine, unexpired, for this file, and the account can still sign in. */
export async function fileLinkUser(fileId: number, token: string) {
  const match = token.match(/^([0-9A-Za-z]{1,40})\.(\d{13})\.([A-Za-z0-9_-]{43})$/)
  if (!match) return null
  const [, userId, expiry, signature] = match
  if (Number(expiry) < Date.now()) return null
  let valid = false
  try {
    valid = await crypto.subtle.verify(
      'HMAC',
      await key(),
      decode(signature!),
      message(fileId, userId!, Number(expiry)),
    )
  } catch {
    return null
  }
  if (!valid) return null
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, userId!) })
  if (!user || user.suspendedAt || user.isGuest) return null
  return toPublicUser(user)
}

/** The full download address of an attachment, signed for `userId`. */
export async function fileLinkUrl(event: H3Event, file: { id: number; name: string }, userId: string) {
  const t = await signFileLink(file.id, userId)
  return publicUrl(event, `/files/${file.id}/${encodeURIComponent(file.name)}?t=${encodeURIComponent(t)}`)
}
