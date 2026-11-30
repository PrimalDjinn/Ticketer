import { sql } from 'drizzle-orm'
import { db } from 'hub:db'

/**
 * Node/Bun with a local SQLite file only (Cloudflare D1 manages this itself). Turns on write-ahead logging and
 * `synchronous = NORMAL`: the usual settings for SQLite behind a server. The default rollback journal syncs the disk
 * several times per commit, and libsql waits for it on the main thread, so on a busy disk every write (a check every
 * minute, a ticket, a chat message) held up all other requests for seconds. WAL is persistent; the rest is per
 * connection, so it's set on every start.
 */
export default defineNitroPlugin(() => {
  if (useRuntimeConfig().hub.db?.driver !== 'libsql') return
  const url = process.env.TURSO_DATABASE_URL || process.env.LIBSQL_URL || process.env.DATABASE_URL || ''
  if (!url.startsWith('file:')) return
  const log = useLogger('database')
  void (async () => {
    try {
      await db.run(sql`PRAGMA journal_mode = WAL`)
      await db.run(sql`PRAGMA synchronous = NORMAL`)
      await db.run(sql`PRAGMA busy_timeout = 5000`)
    } catch (error) {
      log.warn('could not turn on write-ahead logging', { error: error instanceof Error ? error.message : String(error) })
    }
  })()
})
