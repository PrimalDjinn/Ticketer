// @ts-check
/**
 * Naming families: sibling files or folders that share a name prefix and belong in a folder of their own.
 * `ticket-labels.ts`, `ticket-links.ts` and `ticket-merge.ts` side by side should be `ticket/{labels,links,merge}.ts`.
 * See README.md in this folder.
 */
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'

/**
 * @typedef {{ reason: string }} Reasoned
 * @typedef {{
 *   ignoredDirectorySegments: (Reasoned & { segment: string })[],
 *   filenameEntrypoints: (Reasoned & { pattern: string })[],
 *   ignoredMembers: (Reasoned & { directory: string, members: string[] })[],
 * }} StructureConfig
 * @typedef {{ directory: string, prefix: string, members: string[], redundant?: boolean }} Family
 */

/** @type {StructureConfig} */
export const emptyConfig = { ignoredDirectorySegments: [], filenameEntrypoints: [], ignoredMembers: [] }

const sourceExtensions = /\.(?:[cm]?[jt]sx?|vue|md|ya?ml|sh)$/

/** Splits kebab-case, snake_case, PascalCase and camelCase names into lower-case words. */
export function words(name) {
  return name
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .split(/[-_]+/)
    .filter(Boolean)
}

/** @param {string} word */
function singular(word) {
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

/** `chat-send.test.ts` and `chat-send.client.ts` are the same module as `chat-send.ts`. */
function moduleName(/** @type {string} */ name) {
  return name.split('.')[0] || name
}

/** Whole-segment wildcards only: `*` matches one path segment, `**` zero or more. */
export function matchesPathPattern(/** @type {string} */ file, /** @type {string} */ pattern) {
  const segments = file.split('/')
  const parts = pattern.split('/')
  /** @returns {boolean} */
  function matches(/** @type {number} */ f, /** @type {number} */ p) {
    if (p === parts.length) return f === segments.length
    if (parts[p] === '**') return matches(f, p + 1) || (f < segments.length && matches(f + 1, p))
    return f < segments.length && (parts[p] === '*' || parts[p] === segments[f]) && matches(f + 1, p + 1)
  }
  return matches(0, 0)
}

/** Reads and checks a config: every entry needs a reason. */
export function parseConfig(/** @type {unknown} */ value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('structure config must be an object')
  const config = /** @type {Record<string, unknown>} */ (value)
  const fields = /** @type {const} */ (['ignoredDirectorySegments', 'filenameEntrypoints', 'ignoredMembers'])
  for (const key of Object.keys(config)) {
    if (key !== '$comment' && !(/** @type {readonly string[]} */ (fields).includes(key)))
      throw new Error(`structure config: unknown field ${key}`)
  }
  for (const field of fields) {
    const entries = config[field] ?? []
    if (!Array.isArray(entries)) throw new Error(`${field} must be an array`)
    entries.forEach((entry, i) => {
      if (typeof entry?.reason !== 'string' || !entry.reason.trim()) throw new Error(`${field}[${i}] needs a reason`)
    })
    config[field] = entries
  }
  return /** @type {StructureConfig} */ (/** @type {unknown} */ (config))
}

/** The repository's `.structurelint.json`, or no exemptions when there is none. */
export function loadConfig(/** @type {string} */ root) {
  const file = path.join(root, '.structurelint.json')
  return existsSync(file) ? parseConfig(JSON.parse(readFileSync(file, 'utf8'))) : emptyConfig
}

/**
 * Finds naming families among repository-relative POSIX paths.
 * A single-word prefix needs three distinct modules (`ticket-a`, `ticket-b`, `ticket-c`); a compound prefix needs two
 * (`ticket-link-a`, `ticket-link-b`). Inside a folder, repeating the folder's name is redundant (`ticket/ticket-a.ts`).
 * @param {string[]} files
 * @param {StructureConfig} [config]
 * @returns {Family[]}
 */
export function findFamilies(files, config = emptyConfig) {
  const excludedSegments = new Set(config.ignoredDirectorySegments.map((entry) => entry.segment))
  /** @type {Map<string, Set<string>>} */
  const siblings = new Map()
  const add = (/** @type {string} */ directory, /** @type {string} */ name) => {
    const entries = siblings.get(directory) ?? new Set()
    entries.add(name)
    siblings.set(directory, entries)
  }
  for (const file of files) {
    const segments = file.split('/')
    const excludedAt = segments.findIndex((segment, i) => i < segments.length - 1 && excludedSegments.has(segment))
    const limit = excludedAt < 0 ? segments.length : excludedAt + 1
    // Folders count as modules of their parent.
    for (let i = 1; i < limit; i++) add(segments.slice(0, i - 1).join('/') || '.', segments[i - 1] ?? '')
    if (excludedAt >= 0) continue
    if (config.filenameEntrypoints.some((entry) => matchesPathPattern(file, entry.pattern))) continue
    if (sourceExtensions.test(file)) add(path.posix.dirname(file), moduleName(path.posix.basename(file)))
  }

  /** @type {Family[]} */
  const result = []
  for (const [directory, names] of siblings) {
    /** @type {Map<string, string[]>} */
    const groups = new Map()
    const parentTokens = words(path.posix.basename(directory)).map(singular)
    for (const name of names) {
      if (config.ignoredMembers.some((entry) => entry.directory === directory && entry.members.includes(name))) continue
      const tokens = words(name)
      if (tokens[0] === 'use') tokens.shift() // composables: useTicketLabels is in the ticket family
      if (tokens.length < 2) continue
      if (
        directory !== '.' &&
        tokens.length > parentTokens.length &&
        parentTokens.every((word, i) => singular(tokens[i] ?? '') === word)
      ) {
        result.push({ directory, prefix: parentTokens.join('-'), members: [name], redundant: true })
        continue
      }
      const prefix = tokens[0] ?? ''
      groups.set(prefix, [...(groups.get(prefix) ?? []), name])
    }
    const collect = (/** @type {string} */ prefix, /** @type {string[]} */ members) => {
      const depth = prefix.split('-').length
      const minimum = depth >= 2 ? 2 : 3
      if (members.length < 2) return
      /** @type {Map<string, string[]>} */
      const children = new Map()
      for (const member of members) {
        const tokens = words(member)
        if (tokens[0] === 'use') tokens.shift()
        if (tokens.length <= depth) continue
        const key = `${prefix}-${tokens[depth]}`
        children.set(key, [...(children.get(key) ?? []), member])
      }
      const grouped = new Set()
      for (const [child, entries] of children) {
        if (entries.length < 2) continue
        collect(child, entries)
        for (const entry of entries) grouped.add(entry)
      }
      const remaining = members.filter((member) => !grouped.has(member))
      if (remaining.length >= minimum) result.push({ directory, prefix, members: remaining.sort() })
    }
    for (const [prefix, members] of groups) collect(prefix, members)
  }
  return result.sort((a, b) => `${a.directory}/${a.prefix}`.localeCompare(`${b.directory}/${b.prefix}`))
}

/** Stable identity of a family in the baseline. */
export const familyKey = (/** @type {Family} */ family) =>
  `${family.directory}: ${family.redundant ? `redundant ${family.prefix} ${family.members[0]}` : family.prefix}`

/**
 * Splits families into new problems and grandfathered ones. A baselined family fails again when a module joins it.
 * @param {Family[]} families
 * @param {Record<string, string[]>} baseline familyKey → members recorded when it was baselined
 */
export function compareWithBaseline(families, baseline) {
  /** @type {{ family: Family, added: string[] }[]} */
  const fresh = []
  const known = new Set()
  for (const family of families) {
    const key = familyKey(family)
    const recorded = baseline[key]
    if (!recorded) {
      fresh.push({ family, added: family.members })
      continue
    }
    known.add(key)
    const added = family.members.filter((member) => !recorded.includes(member))
    if (added.length) fresh.push({ family, added })
  }
  const stale = Object.keys(baseline).filter((key) => !known.has(key))
  return { fresh, stale }
}
