/**
 * The relay as a plain Node server (Node 22.18 or later runs this TypeScript directly): `node src/node.ts`. Use it where
 * APNs needs HTTP/2 that a Worker can't give, or to run the relay off Cloudflare. Reads the same settings as the
 * Worker from the environment, plus PORT (default 8787) and HOST (default 0.0.0.0).
 */
import { createServer } from 'node:http'
import { http2Fetch } from './http2-fetch.ts'
import { createRelay, type RelayEnv } from './relay.ts'

const env = process.env as RelayEnv
// Plain http(s) mocks (APNS_BASE_URL=http://…) use fetch; Apple's servers get HTTP/2. The control plane's denylist is
// kept in memory.
const handle = createRelay(env, { apnsFetch: env.APNS_BASE_URL?.startsWith('http://') ? undefined : http2Fetch })
const port = Number(process.env.PORT) || 8787

// Pushes per key go to the control plane once a minute, and once more on the way out.
const reporting = setInterval(() => void handle.reportUsage(), 60_000)
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    clearInterval(reporting)
    void handle.reportUsage().finally(() => process.exit(0))
  })

createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const request = new Request(new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`), {
    method: req.method,
    headers: Object.entries(req.headers).flatMap(([k, v]) =>
      v === undefined ? [] : [[k, Array.isArray(v) ? v.join(', ') : v] as [string, string]],
    ),
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
  })
  try {
    const response = await handle(request)
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch (error) {
    console.error(error)
    res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"relay_error"}')
  }
}).listen(port, process.env.HOST || '0.0.0.0', () => console.log(`push relay listening on ${port}`))
