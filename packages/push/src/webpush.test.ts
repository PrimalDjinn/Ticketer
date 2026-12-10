import { describe, expect, it } from 'vitest'
import { fromBase64url, toBase64url } from './base64url.ts'
import { concatBytes, encryptPushPayload, hkdf } from './webpush.ts'

const encoder = new TextEncoder()

/** The receiving side of RFC 8291, as a phone's UnifiedPush library or a browser does it. */
async function decrypt(body: Uint8Array<ArrayBuffer>, receiver: CryptoKeyPair, authSecret: Uint8Array<ArrayBuffer>) {
  const salt = body.slice(0, 16)
  const recordSize = new DataView(body.buffer, 16, 4).getUint32(0)
  const idLength = body[20]!
  const senderPublic = body.slice(21, 21 + idLength)
  const cipher = body.slice(21 + idLength)
  const uaPublic = new Uint8Array((await crypto.subtle.exportKey('raw', receiver.publicKey)) as ArrayBuffer)
  const senderKey = await crypto.subtle.importKey('raw', senderPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdh = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: senderKey }, receiver.privateKey, 256),
  )
  const ikm = await hkdf(authSecret, ecdh, concatBytes(encoder.encode('WebPush: info\0'), uaPublic, senderPublic), 256)
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 128)
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 96)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, cipher))
  expect(plain[plain.length - 1]).toBe(2) // last record delimiter
  return { recordSize, text: new TextDecoder().decode(plain.slice(0, -1)) }
}

describe('Web Push encryption (UnifiedPush and browsers)', () => {
  it('round-trips a push through RFC 8291 aes128gcm', async () => {
    const receiver = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ])) as CryptoKeyPair
    const auth = crypto.getRandomValues(new Uint8Array(16))
    const p256dh = toBase64url((await crypto.subtle.exportKey('raw', receiver.publicKey)) as ArrayBuffer)
    const message = JSON.stringify({
      title: 'Acme',
      body: 'Jane mentioned you on #12',
      link: '/tickets/12',
      server: 'https://tickets.example.com',
    })
    const body = await encryptPushPayload({ p256dh, auth: toBase64url(auth) }, encoder.encode(message))
    expect(body.length).toBeLessThan(4096)
    const { recordSize, text } = await decrypt(body, receiver, fromBase64url(toBase64url(auth)))
    expect(recordSize).toBe(4096)
    expect(JSON.parse(text)).toEqual(JSON.parse(message))
  })

  it('uses a new key and salt for every message', async () => {
    const receiver = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ])) as CryptoKeyPair
    const sub = {
      p256dh: toBase64url((await crypto.subtle.exportKey('raw', receiver.publicKey)) as ArrayBuffer),
      auth: toBase64url(new Uint8Array(16)),
    }
    const [a, b] = await Promise.all([
      encryptPushPayload(sub, encoder.encode('x')),
      encryptPushPayload(sub, encoder.encode('x')),
    ])
    expect(toBase64url(a)).not.toBe(toBase64url(b))
  })
})
