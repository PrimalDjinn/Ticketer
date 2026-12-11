import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import lucide from '@iconify-json/lucide/icons.json' with { type: 'json' }
import { DEFAULT_SESSION_COOKIE } from './shared/utils/base-path'
import { SCHEDULED_TASKS } from './shared/utils/scheduled-tasks'

// Two deploy targets from one codebase:
//   - Cloudflare (`pnpm build:cloudflare`, preset cloudflare-durable): D1 + R2 + a Durable Object for realtime.
//   - Node/Bun (`pnpm build:node`, preset node-server): libsql SQLite file + filesystem blobs under `.data/`.
// NuxtHub picks the drivers from the preset, so app code only ever imports `hub:db` / `hub:blob`.
const preset = process.env.NITRO_PRESET || ''
const basePathEnv = fileURLToPath(new URL('./server/base-path-env.ts', import.meta.url))
const isCloudflare = preset.startsWith('cloudflare')
// A third build for the desktop and mobile apps (apps/native, `pnpm native:frontend`): the same pages built
// client-only into `.output-native/public`, talking to a server the person chooses at runtime. See app/native/.
const isNative = process.env.NUXT_TARGET === 'native'
// The UX prototypes under /_design: in `nuxt dev`, or in any build with TENZI_DESIGN=1. Production builds leave them out.
const designPrototypes = !isNative && (process.env.TENZI_DESIGN === '1' || process.env.NODE_ENV === 'development')

// Cloudflare resources are declared in the repository's wrangler.jsonc (at the root); scripts/build.mjs applies
// per-deployment IDs from the environment (CF_D1_DATABASE_ID, CF_R2_BUCKET, CF_WORKER_NAME, CF_CUSTOM_DOMAIN,
// CF_SEND_EMAIL) after the build.

export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',
  devtools: { enabled: true },

  // The apps' build has no server code: no database or blob storage (NuxtHub refuses `nuxt generate` anyway), and an
  // empty server directory. Their pages render in the app, and app/native points requests at the chosen server.
  modules: ['@nuxt/ui', '@nuxtjs/mdc', ...(isNative ? [] : ['@nuxthub/core']), 'nuxt-auth-utils'],
  ...(isNative && { serverDir: fileURLToPath(new URL('./.native-server', import.meta.url)) }),
  ssr: !isNative,
  // After Nuxt's own (router, head) and before every other plugin, so the session and branding requests already go to
  // the chosen server.
  plugins: isNative ? [{ src: fileURLToPath(new URL('./app/native/plugin.client.ts', import.meta.url)), mode: 'client', order: -10 }] : [],
  hooks: {
    // The apps' `$fetch` follows the server chosen at runtime (app/native/fetch.ts).
    'app:templates'(app) {
      const template = isNative && app.templates.find((t) => t.filename === 'fetch.client.mjs')
      if (!template) return
      const delegate = JSON.stringify(fileURLToPath(new URL('./app/native/fetch.ts', import.meta.url)))
      template.getContents = () =>
        [
          "import { $fetch as _$fetch } from 'ofetch'",
          "import { baseURL } from '#internal/nuxt/paths'",
          `import { delegatingFetch } from ${delegate}`,
          'export const $fetch = /*#__PURE__*/ (() => (globalThis.$fetch ||= delegatingFetch(_$fetch.create({ baseURL: baseURL() }))))()',
        ].join('\n')
    },
    'pages:extend'(pages) {
      if (isNative) pages.push({ name: 'native-connect', path: '/native/connect', file: fileURLToPath(new URL('./app/native/connect.vue', import.meta.url)) })
      // Design prototypes (app/design, design/ux/proposal.md): mock data only, at /_design. Never in a production build
      // unless asked for with TENZI_DESIGN=1, e.g. to screenshot them.
      if (designPrototypes) {
        for (const name of ['index', 'home-agent', 'home-admin', 'settings', 'tickets']) {
          pages.push({
            name: `design-${name}`,
            path: name === 'index' ? '/_design' : `/_design/${name}`,
            file: fileURLToPath(new URL(`./app/design/pages/${name}.vue`, import.meta.url)),
          })
        }
      }
    },
  },

  // Markdown in descriptions and comments, rendered with Nuxt UI's prose components. See app/utils/markdown.ts.
  // No syntax highlighting (Nuxt UI turns it on): it would add shiki and its grammars to the Worker bundle.
  mdc: { headings: { anchorLinks: false }, highlight: false },

  css: ['~/assets/css/main.css'],

  // The path the site is served at is set when the server starts (NUXT_APP_BASE_URL, e.g. /acme/), not at build time:
  // the same build runs at / and under a path. See server/base-path-env.ts and shared/utils/base-path.ts.
  app: {
    head: {
      title: 'Tenzi',
      htmlAttrs: { lang: 'en' },
      // The icon link is added by app/plugins/site.ts, with the base path.
    },
  },

  hub: {
    db: isCloudflare
      ? // No database id here: the `DB` binding comes from wrangler.jsonc (NuxtHub would add a duplicate binding).
        { dialect: 'sqlite', driver: 'd1' }
      : {
          dialect: 'sqlite',
          // Production builds read LIBSQL_URL at runtime (see server/plugins/00.database-url.ts). Dev pins its own
          // file so a DATABASE_URL left over from another project (e.g. postgres://) can never be picked up.
          driver: 'libsql',
          ...(process.env.NODE_ENV !== 'production' && { connection: { url: process.env.LIBSQL_URL || 'file:.data/db/sqlite.db' } }),
          // The database lives on the container volume, not the build machine: migrations run on boot
          // (server/plugins/migrations.ts) instead of at build time.
          applyMigrationsDuringBuild: false,
        },
    // Relative on purpose: NuxtHub would otherwise bake the build machine's absolute path into the server bundle.
    // Resolved against the working directory at runtime (`/app/.data/blob` in the Docker image).
    blob: isCloudflare ? { driver: 'cloudflare-r2', binding: 'BLOB' } : { driver: 'fs', dir: '.data/blob' },
  },

  runtimeConfig: {
    // Public API and webhooks (docs/reference/api.md, docs/reference/webhooks.md).
    api: {
      // Requests per minute per access token (NUXT_API_RATE_LIMIT). Counted per server process or Worker instance.
      rateLimit: 600,
    },
    webhooks: {
      // Let webhooks reach private and local addresses, and plain http (NUXT_WEBHOOKS_ALLOW_PRIVATE_NETWORK), for
      // receivers such as n8n on the same network. Off by default: it lets admins make the server call internal hosts.
      allowPrivateNetwork: false,
    },
    // Public address (NUXT_SITE_URL), e.g. https://tickets.example.com: the origin of every link Tenzi sends out
    // (emails, push, links given to other apps, GitHub), followed by the base path (NUXT_APP_BASE_URL). Unset = the
    // address of the request, or for scheduled jobs the address the team last used. See server/utils/site.ts.
    siteUrl: '',
    // The sign-in cookie (nuxt-auth-utils). Declared so NUXT_SESSION_NAME and NUXT_SESSION_COOKIE_PATH apply; under a base
    // path both default to values of their own (server/base-path-env.ts).
    session: {
      name: DEFAULT_SESSION_COOKIE,
      cookie: { path: '/' },
    },
    // Content-Security-Policy on pages (NUXT_CONTENT_SECURITY_POLICY): unset = enforced, `report-only` = only reported in
    // the browser console, `off` = none. See server/plugins/content-security-policy.ts.
    contentSecurityPolicy: '',
    // Which forwarding header tells the visitor's address on Node (NUXT_TRUST_PROXY), for rate limits and logs: unset =
    // none (the connecting address), `true` or a number of proxies = X-Forwarded-For, `cloudflare` = CF-Connecting-IP.
    // Cloudflare Workers always use CF-Connecting-IP. See shared/utils/client-ip.ts.
    trustProxy: '',
    // Initial admin, created on first start when no account has this email (NUXT_ADMIN_EMAIL, NUXT_ADMIN_PASSWORD,
    // NUXT_ADMIN_NAME). An existing account is never modified. See also `pnpm admin`.
    admin: {
      email: '',
      password: '',
      name: 'admin',
    },
    mail: {
      // Sender for password reset mail (NUXT_MAIL_FROM), e.g. "Tenzi <noreply@your-domain>". On Cloudflare the
      // domain must be onboarded to Email Sending. Unset = reset links are logged instead of mailed.
      from: '',
      // Node only: SMTP connection string, e.g. smtps://user:pass@smtp.gmail.com:465
      smtpUrl: '',
    },
    // GitHub issues sync (NUXT_GITHUB_*): a GitHub App, usually created from Settings → GitHub. Each field set here wins
    // over the stored one. apiUrl/webUrl point at GitHub Enterprise Server when set.
    github: {
      appId: '',
      appSlug: '',
      privateKey: '', // PEM; literal \n sequences are accepted
      webhookSecret: '',
      apiUrl: '', // default https://api.github.com
      webUrl: '', // default https://github.com
    },
    // AI (NUXT_AI_*, rfcs/0002-ai.md). Turned on and configured in Settings → AI; each secret set here wins over the one
    // stored there, so deployments can keep keys out of the database. On Cloudflare, Workers AI uses the AI binding.
    ai: {
      apiKey: '', // OpenAI- or Anthropic-compatible provider
      cloudflareAccountId: '', // Workers AI from Node (no binding)
      cloudflareApiToken: '',
      openrouterApiKey: '', // Jev classifier, through OpenRouter
    },
    // Bot protection for sign-up, password reset and visitor tickets/chats (NUXT_CAPTCHA_*): provider turnstile,
    // recaptcha (v2 checkbox) or none. Each field set here wins over Settings → Bot protection.
    captcha: {
      provider: '',
      siteKey: '',
      secretKey: '',
    },
    // Single sign-on with any OpenID Connect provider (Authentik, Keycloak, Entra ID, Google…), NUXT_OIDC_*. Each field
    // set here wins over Settings → Sign-in, where admins can configure the rest. Empty = not pinned. See the README.
    oidc: {
      enabled: '', // NUXT_OIDC_ENABLED: true/false; implied true when issuer and client id both come from env
      issuer: '', // NUXT_OIDC_ISSUER, e.g. https://auth.example.com/application/o/tenzi/
      clientId: '',
      clientSecret: '',
      name: '', // button label; default "Single sign-on"
      scopes: '', // default "openid email profile"
      defaultRole: '', // role for brand-new people: external (default), viewer, member, or none
      groupsClaim: '', // default "groups"
      roleGroups: '', // e.g. admin:tenzi-admins,member:staff,viewer:auditors,external:customers
      only: '', // true = hide the password form and password sign-up/reset
      // Escape hatch (NUXT_OIDC_ALLOW_PASSWORD=true): password sign-in, sign-up and reset work whatever the SSO-only
      // setting says. For when the identity provider is down and no admin can get in with a password.
      allowPassword: '',
      redirectUrl: '', // only behind proxies that hide the public origin: https://tickets.example.com/auth/oidc/callback
    },
    // Pushes to the desktop and mobile app on phones (server/utils/push/). FCM and APNs only accept the app publisher's
    // credentials, so they go through a push relay (apps/push-relay): its address and this server's key
    // (`<id>.<secret>`), NUXT_PUSH_RELAY_URL and NUXT_PUSH_RELAY_KEY. Managed workspaces get both from the control plane.
    push: {
      relayUrl: '',
      relayKey: '',
    },
    // Personal pages through Telegram (rfcs/0004-urgent-paging.md): NUXT_TELEGRAM_BOT_TOKEN wins over the bot token an
    // admin stores under Monitoring > Paging. NUXT_TELEGRAM_API_URL points at another Bot API server (a self-hosted
    // telegram-bot-api, or a stand-in for tests); default https://api.telegram.org.
    telegram: {
      botToken: '',
      apiUrl: '',
    },
    // NUXT_FCM_SERVICE_ACCOUNT: a Firebase service account (JSON) to send Android pushes straight to FCM, for servers
    // whose people use their own build of the app. Wins over the relay for FCM; APNs still needs the relay.
    fcmServiceAccount: '',
    // Managed mode, for a hosting service that runs one workspace per team (apps/docs/guide/managed-mode.md). Self-hosted
    // instances leave all of these empty: no limits, every setting editable. See server/utils/entitlements.ts.
    managed: '', // NUXT_MANAGED=true turns it on
    workspaceId: '', // NUXT_WORKSPACE_ID: also the prefix of every new blob
    entitlements: '', // NUXT_ENTITLEMENTS: the plan, a JWS signed by the control plane
    entitlementsPublicKey: '', // NUXT_ENTITLEMENTS_PUBLIC_KEY: Ed25519 public key(s) the control plane signs with
    managedName: '', // NUXT_MANAGED_NAME: shown as "Managed by …"
    managedConsoleUrl: '', // NUXT_MANAGED_CONSOLE_URL: where the plan, export and deletion are handled
    managedOidcIssuer: '', // NUXT_MANAGED_OIDC_*: "Sign in with <service>"
    managedOidcClientId: '',
    managedOidcClientSecret: '',
    managedOidcName: '',
    public: {
      // NUXT_PUBLIC_APP_NAME: the name shown everywhere. Empty = Settings → Branding ("Tenzi" until set there).
      appName: '',
    },
  },

  nitro: isNative
    ? // `nuxt generate` for the apps writes next to, never over, the server build.
      { output: { dir: '.output-native' } }
    : {
        // Evaluated before the rest of the server, so the base path can pick the session cookie's name and path before Nitro
        // reads its runtime config from the environment.
        unenv: { polyfill: [basePathEnv] },
        // Nitro treats packages as free of side effects unless listed. Kept although nothing uses their exports:
        //  - basePathEnv only sets environment variables;
        //  - the Reflect metadata polyfill is needed by passkey verification (@simplewebauthn/server → tsyringe) before it
        //    loads: see server/utils/passkeys.ts.
        moduleSideEffects: [basePathEnv, 'reflect-metadata'],
        // Workers send mail through the EMAIL binding; keep the SMTP client out of the Worker bundle.
        alias: isCloudflare ? { nodemailer: fileURLToPath(new URL('./server/stubs/nodemailer.ts', import.meta.url)) } : {},
        // Email templates in server/emails are Vue components (Vue Email); the server bundle needs to compile them.
        rollupConfig: { plugins: [vue()] },
        experimental: {
          websocket: true,
          tasks: true,
        },
        // shared/utils/scheduled-tasks.ts. On Cloudflare the same crons must be listed under `triggers.crons` in
        // wrangler.jsonc; managed workspaces without cron triggers are run through `POST /api/managed/cron`.
        scheduledTasks: Object.fromEntries(Object.entries(SCHEDULED_TASKS).map(([cron, tasks]) => [cron, [...tasks]])),
        // Migrations ship with the server so the Node build can apply them to the volume on boot.
        serverAssets: [{ baseName: 'migrations', dir: './db/migrations/sqlite' }],
        // Bindings, the Durable Object and its migrations live in the root wrangler.jsonc, which Nitro merges into the output.
        cloudflare: {
          deployConfig: true,
          nodeCompat: true,
        },
      },

  vite: {
    optimizeDeps: { include: ['zod', '@vueuse/core'] },
    // `__NATIVE__` is true only in the apps' build, so their code drops out of the web build.
    define: { __NATIVE__: JSON.stringify(isNative) },
  },

  // The apps have no icon endpoint and may be offline: every Lucide icon ships inside them instead.
  icon: isNative
    ? { provider: 'none', clientBundle: { icons: [...Object.keys(lucide.icons), ...Object.keys(lucide.aliases ?? {})].map((name) => `lucide:${name}`), sizeLimitKb: 2048 } }
    : { serverBundle: { collections: ['lucide'] } },

  typescript: {
    strict: true,
  },
})
