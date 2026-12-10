import { defineConfig } from 'vitepress'
import llmstxt from 'vitepress-plugin-llms'

export default defineConfig({
  title: 'Ticketer',
  description: 'Help desk, public issue tracker and project tracker. Runs on Cloudflare Workers or Docker.',
  base: '/Ticketer/',
  cleanUrls: true,
  lastUpdated: true,
  head: [['link', { rel: 'icon', href: '/Ticketer/favicon.ico' }]],
  // llms.txt and llms-full.txt, plus a .md copy of every page, for AI assistants.
  vite: { plugins: [llmstxt()] },
  themeConfig: {
    nav: [
      { text: 'Get started', link: '/guide/overview' },
      { text: 'Administer', link: '/admin/first-admin' },
      { text: 'Use', link: '/use/tickets' },
      { text: 'Integrate', link: '/integrate/' },
      { text: 'Reference', link: '/reference/environment-variables' },
    ],
    sidebar: [
      {
        text: 'Get started',
        items: [
          { text: 'Overview', link: '/guide/overview' },
          { text: 'Deploy to Cloudflare', link: '/guide/deploy-cloudflare' },
          { text: 'Run with Docker', link: '/guide/docker' },
          { text: 'Local development', link: '/guide/local-development' },
          { text: 'Run as a hosted service', link: '/guide/managed-mode' },
        ],
      },
      {
        text: 'Administer',
        items: [
          { text: 'Create the first admin', link: '/admin/first-admin' },
          { text: 'Invite people and manage roles', link: '/admin/invite-people' },
          { text: "Manage members' accounts", link: '/admin/members' },
          { text: 'Control who can sign up', link: '/admin/sign-up' },
          { text: 'Brand your site', link: '/admin/branding' },
          { text: 'Set up email', link: '/admin/email' },
          { text: 'Require two-factor sign-in', link: '/admin/two-factor' },
          { text: 'Set up single sign-on', link: '/admin/single-sign-on' },
          { text: 'Set up single sign-on with Authentik', link: '/admin/sso-authentik' },
          { text: 'Protect forms from bots', link: '/admin/bot-protection' },
          { text: 'Set up due-date reminders', link: '/admin/reminders' },
          { text: 'Delete accounts and personal data', link: '/admin/delete-accounts' },
          { text: 'Sync projects with GitHub issues', link: '/admin/github' },
          { text: 'Connect an app', link: '/admin/integrations' },
          { text: 'Monitor services and get alerts', link: '/admin/monitoring' },
          { text: 'Set up AI', link: '/admin/ai' },
          { text: 'Automate routine work', link: '/admin/automations' },
          { text: 'Install and manage apps', link: '/admin/apps' },
          { text: 'Send events to other tools', link: '/admin/webhooks' },
          { text: 'Control API access', link: '/admin/api' },
          { text: 'Review the audit log', link: '/admin/audit-log' },
        ],
      },
      {
        text: 'Use Ticketer',
        items: [
          { text: 'Work with tickets', link: '/use/tickets' },
          { text: 'Publish an issue', link: '/use/public-issues' },
          { text: 'Answer support chats', link: '/use/support-inbox' },
          { text: 'Plan work in projects', link: '/use/projects' },
          { text: 'Get notifications', link: '/use/notifications' },
          { text: 'Manage your account', link: '/use/account' },
        ],
      },
      {
        text: 'Integrate your app',
        items: [
          { text: 'Choose an integration flow', link: '/integrate/' },
          { text: 'Use the API', link: '/integrate/api' },
          { text: 'Receive webhooks', link: '/integrate/webhooks' },
          { text: 'Connect an AI assistant (MCP)', link: '/integrate/mcp' },
          { text: 'Build an app', link: '/integrate/apps' },
          { text: 'Create a login link', link: '/integrate/login-link' },
          { text: 'Redirect with an API key', link: '/integrate/redirect' },
          { text: 'Create signed launch links', link: '/integrate/signed-links' },
          { text: 'Create prefill links', link: '/integrate/prefill-links' },
          { text: "Look up a person's tickets", link: '/integrate/tickets' },
          { text: 'Delete a person', link: '/integrate/delete-people' },
          { text: 'Security model', link: '/integrate/security' },
          { text: 'Handle integration errors', link: '/integrate/errors' },
          { text: 'Use an AI coding assistant', link: '/integrate/ai-assistants' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Environment variables', link: '/reference/environment-variables' },
          { text: 'Roles and permissions', link: '/reference/roles' },
          { text: 'Integration API', link: '/reference/integration-api' },
          { text: 'Command-line tool', link: '/reference/cli' },
          { text: 'Troubleshooting', link: '/reference/troubleshooting' },
        ],
      },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/ChibaLLC/Ticketer' }],
    search: { provider: 'local' },
    editLink: {
      pattern: 'https://github.com/ChibaLLC/Ticketer/edit/main/apps/docs/:path',
      text: 'Edit this page on GitHub',
    },
    footer: {
      message: 'Released under the Apache License 2.0.',
    },
  },
})
