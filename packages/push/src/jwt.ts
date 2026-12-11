/**
 * The two JWTs push providers want, signed with WebCrypto: RS256 for Google's service accounts (FCM) and ES256 for
 * Apple's token-based APNs keys (.p8). WebCrypto's ECDSA signatures are already in JOSE's r‖s form.
 */
import { fromBase64url, toBase64url } from './base64url.ts'

export type JwtAlgorithm = 'RS256' | 'ES256'

const ALGORITHMS = {
  RS256: { import: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, sign: { name: 'RSASSA-PKCS1-v1_5' } },
  ES256: { import: { name: 'ECDSA', namedCurve: 'P-256' }, sign: { name: 'ECDSA', hash: 'SHA-256' } },
} as const

/** A PKCS #8 private key in PEM (`-----BEGIN PRIVATE KEY-----`). Literal `\n` sequences (from env files) are accepted. */
export async function importPrivateKey(pem: string, algorithm: JwtAlgorithm): Promise<CryptoKey> {
  const body = pem
    .replace(/\\n/g, '\n')
    .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '')
  if (!body) throw new Error('The private key is empty')
  try {
    return await crypto.subtle.importKey(
      'pkcs8',
      fromBase64url(body.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')),
      ALGORITHMS[algorithm].import,
      false,
      ['sign'],
    )
  } catch {
    throw new Error(`The private key is not a PKCS #8 ${algorithm === 'RS256' ? 'RSA' : 'P-256'} key in PEM`)
  }
}

export async function signJwt(
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
  key: CryptoKey,
  algorithm: JwtAlgorithm,
) {
  const input = `${toBase64url(JSON.stringify({ ...header, alg: algorithm }))}.${toBase64url(JSON.stringify(claims))}`
  const signature = await crypto.subtle.sign(ALGORITHMS[algorithm].sign, key, new TextEncoder().encode(input))
  return `${input}.${toBase64url(signature)}`
}
