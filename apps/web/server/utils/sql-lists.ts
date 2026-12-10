import { getTableColumns, sql, type Column, type SQL, type SQLWrapper, type Table } from 'drizzle-orm'

/**
 * Cloudflare D1 refuses statements with more than 100 bound parameters (libsql allows far more, so this only shows up
 * on Workers). `inArray` binds one parameter per value and a multi-row insert one per column per row, so anything whose
 * size grows with the data has to go through the helpers below.
 */
export const MAX_BOUND_PARAMS = 100

/**
 * `column IN (values)` for a list of any length: the whole list is bound as a single JSON parameter and expanded with
 * `json_each`, so the statement stays at one parameter. Preferred over splitting into several queries, which would eat
 * into the Worker's per-invocation query limit.
 */
export function inList(column: Column | SQLWrapper, values: readonly (string | number | null | undefined)[]): SQL {
  const unique = [...new Set(values.filter((v) => v != null))]
  if (!unique.length) return sql`0`
  return sql`${column} in (select value from json_each(${JSON.stringify(unique)}))`
}

/** `column NOT IN (values)` for a list of any length; see `inList`. */
export function notInList(column: Column | SQLWrapper, values: readonly (string | number | null | undefined)[]): SQL {
  const unique = [...new Set(values.filter((v) => v != null))]
  if (!unique.length) return sql`1`
  return sql`${column} not in (select value from json_each(${JSON.stringify(unique)}))`
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (!(size >= 1)) throw new RangeError('chunk size must be at least 1')
  const parts: T[][] = []
  for (let i = 0; i < items.length; i += size) parts.push(items.slice(i, i + size))
  return parts
}

/**
 * Rows per multi-row INSERT into `table`. Drizzle binds a value for every column it doesn't write as a literal null
 * (including columns left to their defaults), so the table's column count is the safe bound per row. `extra` reserves
 * parameters used elsewhere in the statement, such as an ON CONFLICT ... SET clause.
 */
export function rowsPerInsert(table: Table, extra = 0) {
  return Math.max(1, Math.floor((MAX_BOUND_PARAMS - 1 - extra) / Object.keys(getTableColumns(table)).length))
}

/** Runs `run` on consecutive slices of `items`, one after another, and concatenates the results. */
export async function inChunks<T, R>(items: readonly T[], size: number, run: (part: T[]) => PromiseLike<R[]>): Promise<R[]> {
  const out: R[] = []
  for (const part of chunk(items, size)) out.push(...(await run(part)))
  return out
}
