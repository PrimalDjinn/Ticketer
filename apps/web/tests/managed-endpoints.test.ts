// Managed mode's control-plane endpoints (apps/docs/guide/managed-mode.md): control tokens, the usage counts behind
// `GET /api/managed/usage`, and the scheduled runs behind `POST /api/managed/cron`. The queries run on an in-memory
// SQLite database brought up with the real migrations.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test } from 'vitest'
import { createClient } from '@libsql/client'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/libsql'
import * as tables from '../server/db/schema.ts'
import { countUsage } from '../server/utils/managed/usage-counts.ts'
import { acquireScheduleLock, runSchedule, SCHEDULE_RULES } from '../server/utils/managed/scheduled-runs.ts'
import { claimTokenId, pruneTokenIds } from '../server/utils/managed/token-ids.ts'
import {
  CONTROL_TOKEN_MAX_TTL_SECONDS,
  CONTROL_TYP,
  ENTITLEMENTS_TYP,
  OWNER_BOOTSTRAP_TYP,
  base64UrlEncode,
  verifyControlToken,
} from '../shared/utils/entitlements.ts'
import { SCHEDULED_TASKS, SCHEDULES } from '../shared/utils/scheduled-tasks.ts'

// A key pair made for the test run: nothing secret is stored in the repository.
const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
const other = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
const publicKeys = base64UrlEncode(await crypto.subtle.exportKey('raw', pair.publicKey))
const enc = (value: unknown) => base64UrlEncode(new TextEncoder().encode(JSON.stringify(value)))
async function sign(payload: unknown, opts: { typ?: string; key?: CryptoKey } = {}) {
  const head = enc({ alg: 'EdDSA', typ: opts.typ ?? CONTROL_TYP })
  const body = enc(payload)
  const sig = await crypto.subtle.sign(
    { name: 'Ed25519' },
    opts.key ?? pair.privateKey,
    new TextEncoder().encode(`${head}.${body}`),
  )
  return `${head}.${body}.${base64UrlEncode(sig)}`
}

const now = Math.floor(Date.now() / 1000)
const usageClaims = { workspaceId: 'ws_test1', aud: 'usage', jti: 'ctl_0123456789abcdef', iat: now, exp: now + 120 }
const cronClaims = { ...usageClaims, aud: 'cron', schedule: '* * * * *' }

async function database() {
  const db = drizzle(createClient({ url: ':memory:' }))
  const dir = fileURLToPath(new URL('../server/db/migrations/sqlite/', import.meta.url))
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    const source = readFileSync(dir + file, 'utf8')
    for (const statement of source
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean))
      await db.run(sql.raw(statement))
  }
  return db
}

// ---------------------------------------------------------------------------------------------------------------------
// Control tokens
// ---------------------------------------------------------------------------------------------------------------------

test('control tokens: accepted for their audience, this workspace, and a short life', async () => {
  const usage = await verifyControlToken(await sign(usageClaims), {
    audience: 'usage',
    publicKeys,
    workspaceId: 'ws_test1',
  })
  assert.equal(usage.ok, true)
  assert.equal(usage.ok && usage.payload.jti, usageClaims.jti)
  for (const schedule of SCHEDULES) {
    const cron = await verifyControlToken(await sign({ ...cronClaims, schedule }), {
      audience: 'cron',
      publicKeys,
      workspaceId: 'ws_test1',
    })
    assert.equal(cron.ok && cron.payload.schedule, schedule)
  }
})

test('control tokens: refused with the reason', async () => {
  const reason = async (token: string, audience: 'usage' | 'cron' = 'usage', workspaceId = 'ws_test1') => {
    const result = await verifyControlToken(token, { audience, publicKeys, workspaceId })
    return result.ok ? 'accepted' : result.reason
  }
  assert.equal(
    await reason(await sign(usageClaims, { typ: ENTITLEMENTS_TYP })),
    'signature',
    'a plan document is not a control token',
  )
  assert.equal(
    await reason(await sign(usageClaims, { typ: OWNER_BOOTSTRAP_TYP })),
    'signature',
    'nor is an owner token',
  )
  assert.equal(await reason(await sign(usageClaims, { key: other.privateKey })), 'signature', 'another key')
  assert.equal(await reason(await sign(usageClaims), 'cron'), 'audience', 'a usage token does not run jobs')
  assert.equal(await reason(await sign(cronClaims), 'usage'), 'audience', 'a cron token does not read usage')
  assert.equal(await reason(await sign(usageClaims), 'usage', 'ws_other'), 'workspace')
  assert.equal(await reason(await sign({ ...usageClaims, workspaceId: 'ws_other' })), 'workspace')
  assert.equal(await reason(await sign({ ...usageClaims, iat: now - 600, exp: now - 1 })), 'expired')
  assert.equal(await reason(await sign({ ...usageClaims, exp: now + CONTROL_TOKEN_MAX_TTL_SECONDS + 1 })), 'lifetime')
  assert.equal(await reason(await sign({ ...usageClaims, iat: now + 3600, exp: now + 3700 })), 'future')
  assert.equal(await reason(await sign({ ...usageClaims, jti: 'short' })), 'payload')
  assert.equal(
    await reason(await sign({ ...cronClaims, schedule: undefined }), 'cron'),
    'payload',
    'cron needs a schedule',
  )
  assert.equal(
    await reason(await sign({ ...cronClaims, schedule: '*/5 * * * *' }), 'cron'),
    'payload',
    'only the known schedules',
  )
  assert.equal(await reason('not-a-token'), 'signature')
})

test('control tokens work once', async () => {
  const db = await database()
  const prefix = 'managed.control.jti.'
  assert.equal(await claimTokenId(db, prefix, usageClaims.jti), true)
  assert.equal(await claimTokenId(db, prefix, usageClaims.jti), false, 'replayed')
  assert.equal(await claimTokenId(db, 'managed.bootstrap.jti.', usageClaims.jti), true, 'kinds are kept apart')
  // Pruning only drops ids old enough that their tokens have expired anyway.
  await pruneTokenIds(db, prefix, 60 * 60 * 1000)
  assert.equal(await claimTokenId(db, prefix, usageClaims.jti), false)
  await pruneTokenIds(db, prefix, 60 * 60 * 1000, Date.now() + 2 * 60 * 60 * 1000)
  assert.equal(await claimTokenId(db, prefix, usageClaims.jti), true)
})

// ---------------------------------------------------------------------------------------------------------------------
// Usage
// ---------------------------------------------------------------------------------------------------------------------

test('usage counts people, things and AI the way the plan does', async () => {
  const db = await database()
  const person = (
    id: string,
    role: 'admin' | 'member' | 'viewer' | 'external',
    extra: Partial<typeof tables.users.$inferInsert> = {},
  ) => ({ id, email: `${id}@example.com`, name: id, role, isGuest: false, ...extra })
  await db
    .insert(tables.users)
    .values([
      person('admin1', 'admin'),
      person('member1', 'member'),
      person('member2', 'member'),
      person('suspended', 'member', { suspendedAt: new Date() }),
      { id: 'bot1', role: 'member', isGuest: false, botAppId: 'app1' },
      person('viewer1', 'viewer'),
      person('viewer2', 'viewer', { suspendedAt: new Date() }),
      person('outside', 'external'),
      { id: 'guest1', role: 'member', isGuest: true },
    ])
  const day = 24 * 60 * 60 * 1000
  const invite = (
    n: number,
    role: 'admin' | 'member' | 'viewer' | 'external',
    extra: Partial<typeof tables.invites.$inferInsert> = {},
  ) => ({
    email: `invitee${n}@example.com`,
    role,
    tokenHash: `hash${n}`,
    expiresAt: new Date(Date.now() + day),
    ...extra,
  })
  await db
    .insert(tables.invites)
    .values([
      invite(1, 'member'),
      invite(2, 'member'),
      invite(3, 'viewer'),
      invite(4, 'external'),
      invite(5, 'admin', { expiresAt: new Date(Date.now() - day) }),
      invite(6, 'member', { acceptedAt: new Date() }),
    ])
  await db.insert(tables.monitors).values([
    { name: 'Site', url: 'https://tickets.example.com' },
    { name: 'API', url: 'https://tickets.example.com/api' },
  ])
  await db.insert(tables.alertChannels).values({ name: 'Ops', type: 'webhook', config: '{}' })
  await db
    .insert(tables.automations)
    .values({ id: 'auto1', name: 'Triage', trigger: 'ticket.created', conditions: [], actions: [] })
  const thisMonth = new Date()
  const lastMonth = new Date(Date.UTC(thisMonth.getUTCFullYear(), thisMonth.getUTCMonth(), 1) - day)
  await db.insert(tables.aiUsage).values([
    { feature: 'summary', model: 'm', inputTokens: 1500, outputTokens: 700, createdAt: thisMonth },
    { feature: 'writing', model: 'm', inputTokens: 300, outputTokens: 0, createdAt: thisMonth },
    { feature: 'triage', model: 'm', inputTokens: 99_999, outputTokens: 1, createdAt: lastMonth },
  ])

  const usage = await countUsage(db)
  assert.deepEqual(usage, {
    seats: 3,
    viewers: 1,
    monitors: 2,
    alertChannels: 1,
    automations: 1,
    aiTokensThisMonth: 2500,
    pendingInvitations: { admin: 0, member: 2, viewer: 1, external: 1 },
  })
  assert.doesNotMatch(JSON.stringify(usage), /@|admin1|member1/, 'counts only')
})

// ---------------------------------------------------------------------------------------------------------------------
// Scheduled runs
// ---------------------------------------------------------------------------------------------------------------------

test('the schedules match the Worker cron triggers', () => {
  const wrangler = readFileSync(fileURLToPath(new URL('../../../wrangler.jsonc', import.meta.url)), 'utf8')
  const crons = JSON.parse(/"crons"\s*:\s*(\[[^\]]*\])/.exec(wrangler)![1]!) as string[]
  assert.deepEqual([...crons].sort(), [...SCHEDULES].sort())
})

test('each schedule runs exactly its tasks, and reports each one', async () => {
  const db = await database()
  for (const schedule of SCHEDULES) {
    const ran: string[] = []
    const run = await runSchedule({
      database: db,
      schedule,
      runTask: async (name) => {
        ran.push(name)
        if (name === 'webhooks:deliver') throw new Error('delivery store unavailable')
        return { result: { checked: 1 } }
      },
    })
    assert.deepEqual([...ran].sort(), [...SCHEDULED_TASKS[schedule]].sort(), schedule)
    assert.equal(run.ran, true)
    if (!run.ran) continue
    assert.deepEqual(
      run.tasks.map((t) => t.name),
      [...SCHEDULED_TASKS[schedule]],
    )
    for (const t of run.tasks) {
      if (t.name === 'webhooks:deliver') assert.deepEqual([t.ok, t.error], [false, 'delivery store unavailable'])
      else assert.deepEqual([t.ok, t.result], [true, { checked: 1 }])
    }
    assert.equal(run.ok, schedule !== '* * * * *', 'one failed task marks the run')
  }
})

test('refuses overlapping runs and runs too close together', async () => {
  const db = await database()
  let clock = Date.now()
  const at = () => clock
  let finish!: () => void
  const blocked = new Promise<void>((resolve) => (finish = resolve))
  const first = runSchedule({ database: db, schedule: '* * * * *', now: at, runTask: () => blocked })
  // Let the first run take the lock.
  await new Promise((resolve) => setTimeout(resolve, 20))

  const overlapping = await runSchedule({
    database: db,
    schedule: '* * * * *',
    now: at,
    runTask: async () => assert.fail('must not run'),
  })
  assert.equal(overlapping.ran, false)
  assert.equal(!overlapping.ran && overlapping.reason, 'running')

  const hourly = await runSchedule({
    database: db,
    schedule: '0 * * * *',
    now: at,
    runTask: async () => ({ result: 'ok' }),
  })
  assert.equal(hourly.ran, true, 'other schedules are not blocked')

  finish()
  assert.equal((await first).ran, true)

  clock += 10_000
  const soon = await runSchedule({
    database: db,
    schedule: '* * * * *',
    now: at,
    runTask: async () => assert.fail('must not run'),
  })
  assert.equal(!soon.ran && soon.reason, 'too_soon')

  clock += SCHEDULE_RULES['* * * * *'].minIntervalMs
  assert.equal(
    (await runSchedule({ database: db, schedule: '* * * * *', now: at, runTask: async () => null })).ran,
    true,
  )

  clock += 60_000
  assert.equal(
    (await runSchedule({ database: db, schedule: '0 * * * *', now: at, runTask: async () => null })).ran,
    false,
    'hourly: not again a minute later',
  )
})

test('a run that never finished stops blocking after its lock expires', async () => {
  const db = await database()
  const start = Date.now()
  assert.equal((await acquireScheduleLock(db, '* * * * *', { now: start })).ok, true)
  const held = await acquireScheduleLock(db, '* * * * *', { now: start + 60_000 })
  assert.equal(!held.ok && held.reason, 'running')
  assert.equal(
    (await acquireScheduleLock(db, '* * * * *', { now: start + SCHEDULE_RULES['* * * * *'].lockTtlMs + 1 })).ok,
    true,
  )
})
