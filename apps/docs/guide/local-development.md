# Local development

This page shows you how to run Tenzi from source on your machine, change the database schema, and build both
deployment targets.

The repository is a pnpm workspace: the app is in `apps/web` and these docs in `apps/docs`. Run the commands on this
page from the repository root; they run in the right app.

Use [Nitro](https://nitro.build) for servers and Vue/Nuxt with Nuxt UI for frontends; don't hand-write Worker entry
points or use React. The app's server is Nuxt's Nitro server, and the push relay (`apps/push-relay`) is a plain Nitro
app. When there's a good reason to do otherwise (a library or platform needs it, performance, something Nitro or Nuxt
can't do), ask the owner first and explain why. See
[Stack](https://github.com/ChibaLLC/tenzi/blob/main/AGENTS.md#stack) in `AGENTS.md`.

## Before you begin

- Node.js 22 or later.
- pnpm. The repository pins its version in `package.json` (`packageManager`), so `corepack enable` sets it up.

## Run the development server

1. Clone the repository and install dependencies:

   ```bash
   git clone https://github.com/ChibaLLC/tenzi.git
   cd tenzi
   pnpm install
   ```

2. Optional: copy the example environment file and fill in what you need:

   ```bash
   cp apps/web/.env.example apps/web/.env
   ```

   In development you can leave `NUXT_APP_SECRET` empty. Nuxt then generates a development secret and prints a
   warning. Builds never generate one.

3. Start the server:

   ```bash
   pnpm dev
   ```

4. Open `http://localhost:3000` and select **Create an account**. The first account becomes the admin.

Development data, including the SQLite database at `apps/web/.data/db/sqlite.db` and uploaded files, lives in
`apps/web/.data/`. Set `LIBSQL_URL` to use another database file, for example
`LIBSQL_URL=file:/tmp/tenzi.db pnpm dev`.

::: tip
If you ran Tenzi from source before the app moved to `apps/web`, move your `.data/` folder and `.env` file from the
repository root into `apps/web/` to keep your development data and settings.
:::

## Change the database schema

1. Edit `apps/web/server/db/schema.ts`.
2. Generate a migration:

   ```bash
   pnpm db:generate
   ```

   The migration is written to `apps/web/server/db/migrations/sqlite`.

Migrations apply automatically: when the development server starts, and in production before the server, container
or Worker answers its first request.

## Build

| Command | Output |
| --- | --- |
| `pnpm build:node` | Node server in `apps/web/.output/` (start it with `pnpm start`) |
| `pnpm build:cloudflare` | Cloudflare Worker in `apps/web/.output/`, with `apps/web/.output/server/wrangler.json` |
| `pnpm build` | Cloudflare when it runs in Cloudflare Workers Builds, otherwise Node. Set `NITRO_PRESET` to choose. |

Both builds write to `apps/web/.output/`, so the second build replaces the first.

## Check your changes

| Command | What it checks |
| --- | --- |
| `pnpm lint` | [oxlint](https://oxc.rs/docs/guide/usage/linter) on the code, `v-html` in Vue templates, and file naming (below) |
| `pnpm format:check` | That files your branch adds are formatted with Prettier. `pnpm format` formats them. |
| `pnpm typecheck` | Types, with `vue-tsc` |
| `pnpm test` | Unit tests (Vitest, `*.test.ts` in `apps/web`, `apps/push-relay` and `packages/`) and the tests of the repository scripts |
| `pnpm e2e` | The support journey in a real browser, against the Node build (below) |
| `pnpm syncpack` | That every app asks for the same version of a shared dependency |

CI runs all of them except `pnpm e2e` on every push and pull request, and `pnpm e2e` on pull requests to `staging`.

### Lint rules

`.oxlintrc.json` turns on oxlint's correctness and suspicious rules. Two rules come from the [code rules](https://github.com/ChibaLLC/tenzi/blob/main/AGENTS.md#code-rules):

- Code in `apps/web/app`, `apps/web/server` and `apps/web/shared` can't import Node modules (`node:fs`, `path` and
  the like), because the server also runs on Cloudflare Workers.
- Vue templates can't use `v-html`. Render text people write with `<MDC>` instead.

To allow a single exception, add a comment that says why, on the line before:

```ts
// oxlint-disable-next-line no-restricted-imports -- Node only: returns early on Workers
```

```vue
<!-- lint-allow v-html: an SVG icon we ship -->
```

### Formatting

Prettier settings are in `.prettierrc.json`: no semicolons, single quotes, 120 columns. Most existing files predate
them, so only files a branch adds are checked; formatting an existing file would conflict with every open branch.
Existing files get one full reformat later, when few branches are open (`node scripts/lint/format-new.mjs --all`
lists them).

### File naming

`pnpm lint:structure` asks for a folder when sibling files share a prefix: three files like `ticket-labels.ts`,
`ticket-links.ts` and `ticket-merge.ts` belong in `ticket/`. Pages, API routes, migrations and other files whose names
are URLs or load order are exempt, in `.structurelint.json`. Families that existed before the check are listed in
`scripts/structure/baseline.json` and pass until a new file joins them. See `scripts/structure/README.md`.

### Unit tests

Unit tests use [Vitest](https://vitest.dev). Name a file `*.test.ts` and put it in `apps/web/tests/`, or next to the
code in `apps/web/shared/` or `apps/web/server/`. Tests that need the Nuxt runtime (components, auto-imports) are
named `*.nuxt.test.ts`; they run in a Nuxt environment, which takes about a minute to start.

### End-to-end tests

The tests in `apps/web/e2e/` drive Chromium through the support journey: the first admin signs up, a visitor chats,
the team replies and creates a ticket, and the comment box and the command palette work.

1. Install Chromium once:

   ```bash
   pnpm --filter @tenzi/web exec playwright install chromium
   ```

   On Linux, Chromium needs system libraries. `playwright install --with-deps chromium` installs them, with `sudo`.

2. Build the Node server, then run the tests:

   ```bash
   pnpm build:node
   pnpm e2e
   ```

The tests start `apps/web/.output/server/index.mjs` on port 3150 with a new database in your temporary folder. Set
`E2E_PORT` or `E2E_DB` to change them, or `PLAYWRIGHT_BASE_URL` to test a server you started on an empty database.

### Git hooks

`pnpm install` sets up two Git hooks (not in CI):

- Before a commit: oxlint and the template check on staged files, Prettier on files the commit adds, and the
  file-naming check.
- On the commit message: [Conventional Commits](https://www.conventionalcommits.org), `type(scope): what changed`,
  with type `feat`, `fix`, `docs`, `chore`, `ci`, `deps`, `deps-dev`, `refactor`, `test`, `perf`, `build`, `rfc` or
  `revert`. Merge commits pass.

Set `SKIP_INSTALL_SIMPLE_GIT_HOOKS=1` before `pnpm install` to leave your hooks alone, or `SKIP_SIMPLE_GIT_HOOKS=1`
to skip them for one commit.

`pnpm knip` lists unused files and dependencies. It isn't part of CI; check what it finds before you remove anything.

## Work on the push relay

The push relay (`apps/push-relay`) sends pushes from Tenzi servers to FCM and APNs. It's a Nitro app with its routes in
`apps/push-relay/server/routes/`, built for Cloudflare Workers or for Node from the same code:

```bash
pnpm --filter @tenzi/push-relay dev                # Nitro's development server on http://localhost:8787
pnpm --filter @tenzi/push-relay test               # its tests, with FCM, APNs and the control plane mocked
pnpm --filter @tenzi/push-relay build:node         # a Node server in apps/push-relay/.output/
pnpm --filter @tenzi/push-relay build:cloudflare   # a Worker in apps/push-relay/.output/, with its wrangler.json
```

Its settings, and how to deploy it, are in
[its README](https://github.com/ChibaLLC/tenzi/blob/main/apps/push-relay/README.md).

## Work on these docs

The documentation site uses VitePress and lives in `apps/docs/`:

```bash
pnpm docs:dev     # preview with live reload
pnpm docs:build   # build to apps/docs/.vitepress/dist
```

## What's next

- [Run with Docker](/guide/docker)
- [Command-line tool](/reference/cli)
- [Environment variables](/reference/environment-variables)
