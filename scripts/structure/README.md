# Naming families

`node scripts/structure/check.mjs` (part of `pnpm lint`) asks for a folder when sibling files or folders share a name
prefix:

- Three or more modules with the same first word: `ticket-labels.ts`, `ticket-links.ts` and `ticket-merge.ts` belong
  in `ticket/{labels,links,merge}.ts`.
- Two or more with the same two-word prefix: `ticket-link-github.ts` and `ticket-link-jira.ts` belong in
  `ticket-link/`.
- Inside a folder, repeating its name is redundant: `ticket/ticket-merge.ts` should be `ticket/merge.ts`.

Words split on `-`, `_` and case changes (`TaskCard`, `taskFilters`); a composable's `use` doesn't count. A module's
tests and variants (`merge.test.ts`, `merge.client.ts`) count once. Nuxt keeps component names when you group them:
`components/project/task/Card.vue` is still `<ProjectTaskCard>`.

## Exemptions

`.structurelint.json` lists what the check skips, each with a reason: Nuxt pages, layouts, middleware and plugins,
Nitro API routes, routes, middleware, plugins and tasks (their names are URLs, names or load order), migrations,
public files, the docs, RFCs, the AI skill and GitHub's files. Add an entry there, with its reason, rather than a
special case in the code.

## Baseline

Families that existed when the check was added are in `baseline.json`, with their members. They pass until a module
joins them, so a new file next to `ai-triage.ts` called `ai-search.ts` fails while the existing three don't. Moving a
file into a baselined family counts as joining it.

When you group a baselined family, the check says its entry is fixed; drop it with:

```bash
node scripts/structure/check.mjs --update-baseline
```

Don't use `--update-baseline` to accept a new family: group it, or add an exemption with a reason.

## Modes

| Command                                    | Checks                                                                        |
| ------------------------------------------ | ----------------------------------------------------------------------------- |
| `node scripts/structure/check.mjs`         | Tracked files and new files Git doesn't ignore                                |
| `node scripts/structure/check.mjs --index` | What is staged (the pre-commit hook), so unstaged work doesn't block a commit |

Tests: `node --test scripts/structure/*.test.mjs` (also in `pnpm test`).
