#!/usr/bin/env node
/**
 * Smoke test against a running Tenzi, used by CI on the Node build and the Docker image.
 *
 *   node scripts/ci/smoke.mjs <base-url> [--seed] [--state <file>]
 *
 * <base-url> is where Tenzi is served, with its base path if it has one: http://localhost:3000 or
 * http://localhost:3000/acme (NUXT_APP_BASE_URL=/acme/).
 *
 * --seed   Only the long-standing basics (sign up, a support chat, a ticket, a reply), so it also runs against the
 *          base branch's build in the upgrade test. Writes what it made to --state.
 * default  The full journey, and, with --state, checks that what --seed made is still there (after migrations).
 *
 * Exits non-zero on the first failed step. No dependencies: Node's fetch only.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

const args = process.argv.slice(2)
const base = (args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--state') ?? '').replace(/\/$/, '')
const seedOnly = args.includes('--seed')
const stateFile = args.includes('--state') ? args[args.indexOf('--state') + 1] : null
if (!base) {
  console.error('usage: smoke.mjs <base-url> [--seed] [--state <file>]')
  process.exit(2)
}

const origin = new URL(base).origin
// The base path, without a trailing slash: '' when served at /.
const basePath = new URL(base).pathname.replace(/\/$/, '')

const ADMIN = { email: 'smoke-admin@example.com', name: 'smoke_admin', password: 'smoke-password-123' }

/** A client with its own cookies, like a browser. */
function client(label) {
  const jar = new Map()
  async function call(method, path, body, { expect = [200], form = false } = {}) {
    const headers = { origin, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }
    let payload
    if (body !== undefined && form) {
      payload = new FormData()
      for (const [k, v] of Object.entries(body)) payload.set(k, String(v))
    } else if (body !== undefined) {
      headers['content-type'] = 'application/json'
      payload = JSON.stringify(body)
    }
    const res = await fetch(base + path, { method, headers, body: payload, redirect: 'manual' })
    for (const line of res.headers.getSetCookie()) {
      const cookiePath = /;\s*path=([^;]*)/i.exec(line)?.[1]
      if (cookiePath && cookiePath !== (basePath || '/') && !cookiePath.startsWith(`${basePath}/`)) {
        throw new Error(`${label}: ${method} ${path} set a cookie outside ${basePath || '/'}: ${line.split(';')[0].split('=')[0]}; Path=${cookiePath}`)
      }
      const [pair] = line.split(';')
      const i = pair.indexOf('=')
      jar.set(pair.slice(0, i), pair.slice(i + 1))
    }
    const text = await res.text()
    if (!expect.includes(res.status)) throw new Error(`${label}: ${method} ${path} answered ${res.status}: ${text.slice(0, 300)}`)
    try {
      return { status: res.status, data: JSON.parse(text) }
    } catch {
      return { status: res.status, data: text }
    }
  }
  return { call }
}

let step = 0
async function check(name, fn) {
  step++
  try {
    await fn()
    console.log(`ok ${step} - ${name}`)
  } catch (error) {
    console.log(`not ok ${step} - ${name}`)
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}
function assert(condition, message) {
  if (!condition) throw new Error(message)
}

const admin = client('admin')
const guest = client('guest')
const state = stateFile && existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {}

await check('server answers /healthz', async () => {
  for (let i = 0; i < 60; i++) {
    const ok = await fetch(`${base}/healthz`).then((r) => r.ok).catch(() => false)
    if (ok) return
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error('no healthy answer within 60 s')
})

await check('admin signs up or signs in', async () => {
  const signedUp = await admin.call('POST', '/api/auth/register', ADMIN, { expect: [200, 400, 403, 409] })
  if (signedUp.status !== 200) await admin.call('POST', '/api/auth/login', { email: ADMIN.email, password: ADMIN.password })
  const me = await admin.call('GET', '/api/account')
  assert((me.data.user ?? me.data).role === 'admin', `expected an admin, got ${JSON.stringify(me.data).slice(0, 200)}`)
})

if (state.ticketId && !seedOnly) {
  await check('what the previous release made is still there after migrations', async () => {
    const ticket = await admin.call('GET', `/api/tickets/${state.ticketId}`)
    assert(ticket.data.title === state.ticketTitle, `ticket title changed: ${ticket.data.title}`)
    assert(ticket.data.comments.some((c) => c.body === state.replyBody), 'the seeded reply is missing')
    await admin.call('GET', `/api/conversations/${state.conversationId}`)
  })
}

let conversationId, ticketId
const stamp = Date.now().toString(36)

await check('a visitor starts a support chat as a guest', async () => {
  const created = await guest.call('POST', '/api/conversations', { subject: `Export broken ${stamp}`, body: 'The CSV export fails with a 500' }, { form: true })
  conversationId = created.data.id ?? created.data.conversation?.id
  assert(conversationId, `no conversation id in ${JSON.stringify(created.data).slice(0, 200)}`)
  await guest.call('POST', `/api/conversations/${conversationId}/messages`, { body: 'It started yesterday' }, { form: true })
})

if (seedOnly) {
  await check('the team opens a ticket from the chat and replies', async () => {
    const made = await admin.call('POST', `/api/conversations/${conversationId}/ticket`)
    ticketId = made.data.ticket.id
    await admin.call('POST', `/api/tickets/${ticketId}/comments`, { body: `Seeded reply ${stamp}` }, { form: true })
    if (stateFile) writeFileSync(stateFile, JSON.stringify({ ticketId, ticketTitle: made.data.ticket.title, conversationId, replyBody: `Seeded reply ${stamp}` }))
  })
  console.log(`seeded ticket ${ticketId}`)
  process.exit(0)
}

await check('the team adds an internal note and turns the chat into a ticket with its thread', async () => {
  await admin.call('POST', `/api/conversations/${conversationId}/messages`, { body: 'Probably the new exporter', internal: 'true' }, { form: true })
  const made = await admin.call('POST', `/api/conversations/${conversationId}/ticket`, { copyMessages: true, includeNotes: true })
  ticketId = made.data.ticket.id
  const ticket = await admin.call('GET', `/api/tickets/${ticketId}`)
  assert(ticket.data.comments.some((c) => c.internal && c.body === 'Probably the new exporter'), 'the internal note was not copied')
})

await check('the guest never sees internal notes', async () => {
  const ticket = await guest.call('GET', `/api/tickets/${ticketId}`)
  assert(!ticket.data.comments.some((c) => c.internal), 'the guest received an internal note')
  const chat = await guest.call('GET', `/api/conversations/${conversationId}`)
  assert(!chat.data.messages.some((m) => m.internal), 'the guest received an internal chat note')
})

let taskId
await check('the ticket goes to a project with its comments, and the task links back', async () => {
  const key = `S${stamp.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(-6)}`
  await admin.call('POST', '/api/projects', { name: `Smoke ${stamp}`, key })
  const task = await admin.call('POST', `/api/tickets/${ticketId}/task`, { projectKey: key, copyComments: true, includeNotes: true })
  taskId = task.data.id
  const detail = await admin.call('GET', `/api/tasks/${taskId}`)
  assert(detail.data.support?.ticket.id === ticketId, 'the task does not link back to its ticket')
  assert(detail.data.comments.some((c) => c.internal), 'internal notes did not come along, marked internal')
})

await check('a reply on the ticket also reaches the chat and the task', async () => {
  await admin.call('POST', `/api/tickets/${ticketId}/comments`, { body: `Fixed ${stamp}`, toConversation: 'true', toTasks: 'true' }, { form: true })
  const chat = await guest.call('GET', `/api/conversations/${conversationId}`)
  assert(chat.data.messages.some((m) => m.body === `Fixed ${stamp}`), 'the reply did not reach the chat')
  const task = await admin.call('GET', `/api/tasks/${taskId}`)
  assert(task.data.comments.some((c) => c.body === `Fixed ${stamp}`), 'the reply did not reach the task')
})

await check('a task comment reaches the ticket and the chat as a reply, without echoes or task references for the guest', async () => {
  const body = `Shipped ${stamp}`
  await admin.call('POST', `/api/tasks/${taskId}/comments`, { body, toTicket: 'true', ticketAs: 'reply', toConversation: 'true' }, { form: true })
  const ticket = await admin.call('GET', `/api/tickets/${ticketId}`)
  const posted = ticket.data.comments.filter((c) => c.body === body)
  assert(posted.length === 1 && !posted[0].internal && posted[0].origin?.type === 'task', 'the task comment did not reach the ticket once, as a reply from the task')
  assert(ticket.data.comments.filter((c) => c.body === `Fixed ${stamp}`).length === 1, 'the ticket reply came back from the task')
  const seen = await guest.call('GET', `/api/tickets/${ticketId}`)
  assert(seen.data.comments.some((c) => c.body === body && !c.origin), 'the guest did not get the reply, or learned which task it came from')
  const chat = await guest.call('GET', `/api/conversations/${conversationId}`)
  assert(chat.data.messages.some((m) => m.body === body), 'the reply did not reach the chat')
  const task = await admin.call('GET', `/api/tasks/${taskId}`)
  assert(task.data.comments.filter((c) => c.body === body).length === 1, 'the task comment came back to the task')
})

await check('the team finds a nameless guest by the label they see', async () => {
  const ticket = await admin.call('GET', `/api/tickets/${ticketId}`)
  const label = ticket.data.creatorName ?? ticket.data.ticket?.creatorName
  assert(/^Guest [0-9a-z]{6}$/.test(label ?? ''), `expected a guest label, got ${label}`)
  const tickets = await admin.call('GET', `/api/tickets?q=${encodeURIComponent(label)}`)
  const rows = tickets.data.tickets ?? tickets.data.items ?? tickets.data
  assert(JSON.stringify(rows).includes(`"id":${ticketId}`), `searching "${label}" did not find ticket ${ticketId}`)
  const chats = await admin.call('GET', `/api/conversations?q=${encodeURIComponent(label)}&status=all`)
  assert(JSON.stringify(chats.data).includes(`"id":${conversationId}`), `searching "${label}" did not find conversation ${conversationId}`)
})

await check('invalid form values answer 400, not 500', async () => {
  const comment = await admin.call('POST', `/api/tickets/${ticketId}/comments`, { body: 'x', internal: 'maybe' }, { form: true, expect: [400] })
  assert(String(comment.data?.message ?? '').includes('internal'), `the error should name the field: ${JSON.stringify(comment.data)}`)
  assert(comment.data?.statusMessage === 'Validation Error', `the error should be a Validation Error: ${JSON.stringify(comment.data)}`)
  await admin.call('POST', '/api/tickets', { title: `Bad urgency ${stamp}`, info: 'x', urgency: 'whenever' }, { form: true, expect: [400] })
})

await check('search, the audit log and the main pages answer', async () => {
  const found = await admin.call('GET', `/api/tickets?q=${encodeURIComponent(stamp)}`)
  assert(JSON.stringify(found.data).includes(String(ticketId)), 'ticket search did not find the new ticket')
  const audit = await admin.call('GET', '/api/settings/audit')
  assert(JSON.stringify(audit.data).includes('auth.signed_in') || JSON.stringify(audit.data).includes('user.registered'), 'the audit log is empty')
  for (const page of ['/', '/tickets', `/tickets/${ticketId}`, '/conversations', '/settings']) {
    const res = await admin.call('GET', page)
    assert(typeof res.data === 'string' && res.data.includes('<html'), `${page} did not render`)
    assert(res.data.includes(`${basePath}/_nuxt/`), `${page} does not load its scripts from ${basePath}/_nuxt/`)
  }
})

console.log('smoke test passed')
