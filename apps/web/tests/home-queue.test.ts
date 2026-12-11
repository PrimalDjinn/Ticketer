import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'vitest'
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { asc, eq } from 'drizzle-orm'
import * as schema from '../server/db/schema.ts'
import {
  homeWorkRows,
  homePageDelivery,
  homePageOrder,
  uncoveredMonitor,
  type WorkRow,
} from '../server/utils/home-queue.ts'

async function database() {
  const client = createClient({ url: ':memory:' })
  const db = drizzle(client)
  const dir = new URL('../server/db/migrations/sqlite/', import.meta.url)
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    for (const statement of readFileSync(new URL(file, dir), 'utf8').split('--> statement-breakpoint')) {
      if (statement.trim()) await client.execute(statement)
    }
  }
  await db.insert(schema.users).values([
    { id: 'me', role: 'member', isGuest: false },
    { id: 'customer', role: 'external' },
    { id: 'author', role: 'member', isGuest: false },
  ])
  return { db, client }
}

test('complete counts and independent excerpts, even with more than 500 tasks and tickets', async () => {
  const { db, client } = await database()
  try {
    await client.execute("insert into projects (id,key,name) values (1,'Q','Queue')")
    await client.execute("insert into project_statuses (id,project_id,name) values (1,1,'Open')")
    await client.execute(`with recursive n(i) as (select 1 union all select i+1 from n where i<512)
      insert into tasks (project_id,number,title,status_id,assignee_id,due_date) select 1,i,'Task '||i,1,'me','2026-12-10' from n`)
    await client.execute(`with recursive n(i) as (select 1 union all select i+1 from n where i<512)
      insert into tickets (reference,title,info,assignee_id,urgency) select 'T'||i,'Ticket '||i,'Info','me',case when i=512 then 'Emergency' else 'Default' end from n`)
    await client.execute(
      "insert into conversations (id,customer_id,assignee_id,subject) values (1,'customer','me','Waiting chat')",
    )
    await client.execute(
      "insert into conversation_messages (conversation_id,author_id,body) values (1,'customer','Hello')",
    )
    const rows = await db.all<WorkRow>(homeWorkRows('me', '2026-12-11', '2026-12-18', 1))
    const tasks = rows.filter((r) => r.kind === 'task')
    const tickets = rows.filter((r) => r.kind === 'ticket')
    assert.equal(tasks.length, 25)
    assert.equal(tasks[0]?.total, 512)
    assert.equal(tickets.length, 25)
    assert.equal(tickets[0]?.total, 512)
    assert.equal(tickets[0]?.title, 'Ticket 512')
    assert.equal(rows.find((r) => r.kind === 'chat')?.total, 1)
  } finally {
    client.close()
  }
})

test('Open status wins over comment history, including deleted or role-changed authors', async () => {
  const { db, client } = await database()
  try {
    await client.execute(
      "insert into tickets (id,reference,info,assignee_id,creator_id) values (1,'one','Team created','me','author'),(2,'two','Copied chat','me','customer'),(3,'three','Reopened','me','customer')",
    )
    await client.execute(
      "insert into comments (ticket_id,author_id,body) values (2,'author','Team reply'),(3,'author','Team reply')",
    )
    await client.execute("update tickets set status='Pending' where id=3")
    const read = () => db.all<WorkRow>(homeWorkRows('me', '2026-12-11', '2026-12-18', 1))
    assert.equal((await read()).find((r) => r.id === 3)?.section, 'waiting')
    await client.execute("update tickets set status='Open' where id=3")
    await client.execute("update users set role='external' where id='author'")
    assert.equal((await read()).filter((r) => r.section === 'needsYou').length, 3)
    await client.execute("delete from users where id='author'")
    assert.equal((await read()).filter((r) => r.section === 'needsYou').length, 3)
  } finally {
    client.close()
  }
})

test('mentions fold into returned section rows, and standalone mentions can be paged', async () => {
  const { db, client } = await database()
  try {
    await client.execute("insert into tickets (id,reference,info) values (1,'one','Unassigned')")
    await client.execute(
      "insert into notifications (user_id,type,message,link) values ('me','mention','First','/tickets/1#comment-2'),('me','mention','Second','/tickets/1#comment-3')",
    )
    await client.execute(`with recursive n(i) as (select 2 union all select i+1 from n where i<31)
      insert into notifications (user_id,type,message,link) select 'me','mention','Mention','/tickets/'||i from n`)
    const rows = await db.all<WorkRow>(homeWorkRows('me', '2026-12-11', '2026-12-18', 2))
    assert.equal(rows.filter((r) => r.key === 'ticket:1').length, 1)
    assert.equal(rows.find((r) => r.key === 'ticket:1')?.mentions, 2)
    assert.equal(rows.find((r) => r.kind === 'mention')?.total, 30)
    assert.equal(rows.filter((r) => r.kind === 'mention' && r.rank > 25).length, 5)
  } finally {
    client.close()
  }
})

test('mentions on capped-out unassigned and assigned subjects remain discoverable without duplicating visible rows', async () => {
  const { db, client } = await database()
  try {
    await client.execute(`with recursive n(i) as (select 1 union all select i+1 from n where i<29)
      insert into tickets (id,reference,info,created_at) select i,'pool'||i,'Pool',i from n`)
    await client.execute(`with recursive n(i) as (select 1 union all select i+1 from n where i<29)
      insert into tickets (id,reference,info,assignee_id,created_at) select i+100,'mine'||i,'Assigned','me',i from n`)
    await client.execute("insert into projects (id,key,name) values (1,'Q','Queue')")
    await client.execute("insert into project_statuses (id,project_id,name) values (1,1,'Open')")
    await client.execute(`with recursive n(i) as (select 1 union all select i+1 from n where i<29)
      insert into tasks (project_id,number,title,status_id,assignee_id,due_date)
      select 1,i,'Task '||i,1,'me',date('2026-11-01','+'||(i-1)||' days') from n`)

    // Visible rows fold; the 26th of each section/kind must remain a standalone mention.
    for (const [i, link] of [
      '/tickets/1',
      '/tickets/101',
      '/projects/Q/1',
      '/tickets/26',
      '/tickets/126',
      '/projects/Q/26',
    ].entries()) {
      await client.execute({
        sql: "insert into notifications (user_id,type,message,link,created_at) values ('me','mention','Mention',?,?)",
        args: [`${link}#comment-1`, 100 + i],
      })
    }
    // Fill the first mention page with older mentions, so the omitted subjects must also survive pagination.
    await client.execute(`with recursive n(i) as (select 1 union all select i+1 from n where i<25)
      insert into notifications (user_id,type,message,link,created_at) select 'me','mention','Older','/tickets/'||(1000+i),i from n`)
    const first = await db.all<WorkRow>(homeWorkRows('me', '2026-12-11', '2026-12-18', 1))
    const second = await db.all<WorkRow>(homeWorkRows('me', '2026-12-11', '2026-12-18', 2))
    const visible = ['ticket:1', 'ticket:101', 'task:Q/1']
    const omitted = ['ticket:26', 'ticket:126', 'task:Q/26']
    for (const key of visible) {
      const matches = second.filter((r) => r.key === key)
      assert.equal(matches.length, 1, key)
      assert.notEqual(matches[0]?.kind, 'mention')
      assert.equal(matches[0]?.mentions, 1)
      assert.equal(matches[0]?.total, 29)
    }
    assert.equal(first.filter((r) => r.kind === 'mention').length, 25)
    assert.equal(first.find((r) => r.kind === 'mention')?.total, 28)
    assert.deepEqual(
      second.filter((r) => r.kind === 'mention' && r.rank > 25).map((r) => r.key),
      omitted,
    )
    for (const key of omitted) assert.equal(second.filter((r) => r.key === key).length, 1, key)
  } finally {
    client.close()
  }
})

test('page priorities apply before limit, status is honest and monitor dedup includes pages outside the excerpt', async () => {
  const { db, client } = await database()
  try {
    await client.execute(
      "insert into monitors (id,name,url,state) values (1,'Covered','https://example.com','down'),(2,'Uncovered','https://example.org','down')",
    )
    await client.execute(`with recursive n(i) as (select 1 union all select i+1 from n where i<55)
      insert into pages (id,dedupe_key,source,subject_type,subject_id,severity,state,decision,created_at,updated_at)
      select 'pg_'||i,'ticket:'||i,'ticket','ticket',cast(i as text),case when i>=53 then 'critical' else 'urgent' end,'open','{}',i,i from n`)
    await client.execute(
      "insert into pages (id,dedupe_key,source,subject_type,subject_id,severity,state,decision,created_at,updated_at) values ('monitor','monitor:1','monitor','monitor','1','urgent','open','{}',999,999)",
    )
    await client.execute(
      "insert into page_deliveries (id,page_id,user_id,channel,kind,reason,status,created_at) values ('d1','pg_53','me','app','page','assignee','failed',1),('d2','pg_54','me','app','page','assignee','pending',1),('d3','pg_55','me','app','page','assignee','sent',1),('d4','pg_53','me','webpush','page','assignee','held',1)",
    )
    const delivery = homePageDelivery('me')
    const pages = await db
      .select({ id: schema.pages.id, delivery })
      .from(schema.pages)
      .where(eq(schema.pages.state, 'open'))
      .orderBy(homePageOrder, delivery, asc(schema.pages.createdAt), asc(schema.pages.id))
      .limit(50)
    assert.deepEqual(pages.slice(0, 3), [
      { id: 'pg_55', delivery: 1 },
      { id: 'pg_54', delivery: 2 },
      { id: 'pg_53', delivery: 3 },
    ])
    assert.ok(!pages.some((p) => p.id === 'monitor'))
    await client.execute("delete from page_deliveries where id='d4'")
    assert.equal((await db.select({ delivery }).from(schema.pages).where(eq(schema.pages.id, 'pg_53')))[0]?.delivery, 4)
    assert.deepEqual(await db.select({ id: schema.monitors.id }).from(schema.monitors).where(uncoveredMonitor), [
      { id: 2 },
    ])
  } finally {
    client.close()
  }
})
