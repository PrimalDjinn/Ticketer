/** A minimal `fetch` over HTTP/2 (node:http2), for APNs from the relay's Node server. Node only. */
import { connect, constants, type ClientHttp2Session } from 'node:http2'

const sessions = new Map<string, ClientHttp2Session>()

function session(origin: string) {
  let current = sessions.get(origin)
  if (!current || current.closed || current.destroyed) {
    current = connect(origin)
    current.on('error', () => sessions.delete(origin))
    current.on('close', () => sessions.delete(origin))
    current.unref()
    sessions.set(origin, current)
  }
  return current
}

/** A `fetch` over HTTP/2 for APNs, with one connection per origin as Apple asks. */
export const http2Fetch: typeof fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const headers: Record<string, string> = {
    [constants.HTTP2_HEADER_METHOD]: init.method ?? 'GET',
    [constants.HTTP2_HEADER_PATH]: `${url.pathname}${url.search}`,
  }
  new Headers(init.headers).forEach((value, key) => (headers[key] = value))
  return new Promise<Response>((resolve, reject) => {
    const stream = session(url.origin).request(headers)
    const chunks: Buffer[] = []
    let status = 0
    let responseHeaders = new Headers()
    stream.setTimeout(15_000, () => stream.close(constants.NGHTTP2_CANCEL))
    stream.on('response', (h) => {
      status = Number(h[constants.HTTP2_HEADER_STATUS])
      responseHeaders = new Headers(
        Object.entries(h).flatMap(([k, v]) =>
          k.startsWith(':') || v === undefined ? [] : [[k, String(v)] as [string, string]],
        ),
      )
    })
    stream.on('data', (chunk: Buffer) => chunks.push(chunk))
    stream.on('end', () =>
      resolve(
        new Response(status === 204 || status === 304 ? null : Buffer.concat(chunks), {
          status,
          headers: responseHeaders,
        }),
      ),
    )
    stream.on('error', reject)
    stream.end(typeof init.body === 'string' ? init.body : undefined)
  })
}
