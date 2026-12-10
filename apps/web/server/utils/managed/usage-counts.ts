import { and, count, eq, gt, gte, inArray, isNull, ne, sum } from 'drizzle-orm'
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core'
import * as tables from '../../db/schema'

/**
 * Managed mode: what a workspace uses, counted the way the plan counts it (apps/docs/guide/managed-mode.md). Takes the
 * database as an argument, with explicit imports only, so tests run these queries on a seeded SQLite database.
 * Counts only: nothing here returns anyone's name, email or content.
 */
// Both drivers (libsql and D1) are async SQLite databases; their result types differ.
export type UsageDatabase = BaseSQLiteDatabase<'async', any, any>

export type CountedRole = 'admin' | 'member' | 'viewer'
export const INVITE_ROLES = ['admin', 'member', 'viewer', 'external'] as const
export type InviteRole = (typeof INVITE_ROLES)[number]

/** Active accounts with these roles: not guests, apps' bots or suspended people. */
export async function countActivePeople(database: UsageDatabase, roles: CountedRole[], excludeUserId?: string) {
  const u = tables.users
  const [row] = await database
    .select({ n: count() })
    .from(u)
    .where(
      and(
        inArray(u.role, roles),
        eq(u.isGuest, false),
        isNull(u.botAppId),
        isNull(u.suspendedAt),
        excludeUserId ? ne(u.id, excludeUserId) : undefined,
      ),
    )
  return row?.n ?? 0
}

/** Unanswered invitations that haven't expired. */
export async function countOpenInvites(
  database: UsageDatabase,
  roles: readonly InviteRole[],
  options: { excludeInviteId?: number; now?: Date } = {},
) {
  const i = tables.invites
  const [row] = await database
    .select({ n: count() })
    .from(i)
    .where(
      and(
        inArray(i.role, [...roles]),
        isNull(i.acceptedAt),
        gt(i.expiresAt, options.now ?? new Date()),
        options.excludeInviteId !== undefined ? ne(i.id, options.excludeInviteId) : undefined,
      ),
    )
  return row?.n ?? 0
}

function startOfMonthUtc(now: Date) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}

/** AI tokens (input plus output) used in the calendar month (UTC) of `now`. */
export async function countAiTokensThisMonth(database: UsageDatabase, now = new Date()) {
  const a = tables.aiUsage
  const [row] = await database
    .select({ input: sum(a.inputTokens), output: sum(a.outputTokens) })
    .from(a)
    .where(gte(a.createdAt, startOfMonthUtc(now)))
  return Number(row?.input ?? 0) + Number(row?.output ?? 0)
}

async function countRows(
  database: UsageDatabase,
  table: typeof tables.monitors | typeof tables.alertChannels | typeof tables.automations,
) {
  const [row] = await database.select({ n: count() }).from(table)
  return row?.n ?? 0
}

export interface UsageCounts {
  /** Admins and members, not suspended, not apps' bots. */
  seats: number
  viewers: number
  monitors: number
  alertChannels: number
  automations: number
  aiTokensThisMonth: number
  /** Unanswered, unexpired invitations by the role they offer. */
  pendingInvitations: Record<InviteRole, number>
}

/** Everything the plan limits except storage, which has its own running total (utils/entitlements.ts). */
export async function countUsage(database: UsageDatabase, now = new Date()): Promise<UsageCounts> {
  const [seats, viewers, monitors, alertChannels, automations, aiTokensThisMonth, ...invites] = await Promise.all([
    countActivePeople(database, ['admin', 'member']),
    countActivePeople(database, ['viewer']),
    countRows(database, tables.monitors),
    countRows(database, tables.alertChannels),
    countRows(database, tables.automations),
    countAiTokensThisMonth(database, now),
    ...INVITE_ROLES.map((role) => countOpenInvites(database, [role], { now })),
  ])
  return {
    seats,
    viewers,
    monitors,
    alertChannels,
    automations,
    aiTokensThisMonth,
    pendingInvitations: Object.fromEntries(INVITE_ROLES.map((role, index) => [role, invites[index] ?? 0])) as Record<
      InviteRole,
      number
    >,
  }
}
