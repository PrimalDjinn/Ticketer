/**
 * Web Push message encryption (RFC 8291: aes128gcm content coding of RFC 8188, one record), for browsers' push
 * subscriptions and for UnifiedPush distributors, which use the same scheme. WebCrypto only.
 */
import { fromBase64url } from './base64url.ts'

const encoder = new TextEncoder()

export const concatBytes = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

export async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  bits: number,
) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bits))
}

/** Encrypts `payload` for a subscription's P-256 key (`p256dh`) and auth secret, both base64url. */
export async function encryptPushPayload(
  subscription: { p256dh: string; auth: string },
  payload: Uint8Array<ArrayBuffer>,
) {
  const uaPublic = fromBase64url(subscription.p256dh)
  const authSecret = fromBase64url(subscription.auth)
  const ephemeral = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair
  const asPublic = new Uint8Array((await crypto.subtle.exportKey('raw', ephemeral.publicKey)) as ArrayBuffer)
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, ephemeral.privateKey, 256),
  )

  const ikm = await hkdf(
    authSecret,
    ecdhSecret,
    concatBytes(encoder.encode('WebPush: info\0'), uaPublic, asPublic),
    256,
  )
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 128)
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 96)

  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  // 0x02 marks the last (only) record; no padding.
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concatBytes(payload, new Uint8Array([2]))),
  )
  const recordSize = new Uint8Array([0, 0, 16, 0]) // 4096
  return concatBytes(salt, recordSize, new Uint8Array([asPublic.length]), asPublic, cipher)
}
