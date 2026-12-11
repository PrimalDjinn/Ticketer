import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  absoluteSiteUrl,
  appPathOf,
  basePathLabel,
  cookiePathFor,
  joinBasePath,
  normalizeBasePath,
  parseSiteUrl,
  sessionCookieNameFor,
  stripBasePath,
} from '../shared/utils/base-path.ts'
import { contentSecurityPolicy, inlineScripts, parseCspMode } from '../shared/utils/csp.ts'
import { translateSyncedLinks } from '../shared/utils/github-links.ts'

test('normalises NUXT_APP_BASE_URL', () => {
  for (const value of [undefined, null, '', '/', '//', ' / ']) assert.equal(normalizeBasePath(value), '/')
  for (const value of ['acme', '/acme', '/acme/', '//acme//', 'acme/']) assert.equal(normalizeBasePath(value), '/acme/')
  assert.equal(normalizeBasePath('/teams/acme'), '/teams/acme/')
})

test('the default base changes nothing', () => {
  assert.equal(joinBasePath('/', '/tickets/1'), '/tickets/1')
  assert.equal(joinBasePath('/', '/'), '/')
  assert.equal(joinBasePath('/', 'files/1/a.png'), '/files/1/a.png')
  assert.equal(stripBasePath('/', '/tickets/1'), '/tickets/1')
  assert.equal(cookiePathFor('/'), '/')
  assert.equal(sessionCookieNameFor('/'), 'nuxt-auth-session')
  assert.equal(sessionCookieNameFor(''), 'nuxt-auth-session')
  assert.equal(
    absoluteSiteUrl('https://tickets.example.com', '/', '/auth/reset/abc'),
    'https://tickets.example.com/auth/reset/abc',
  )
  assert.equal(absoluteSiteUrl('https://tickets.example.com', '/'), 'https://tickets.example.com/')
})

test('puts the base in front of app paths', () => {
  assert.equal(joinBasePath('/acme/', '/tickets/1'), '/acme/tickets/1')
  assert.equal(joinBasePath('/acme/', '/tickets/1#comment-2'), '/acme/tickets/1#comment-2')
  assert.equal(joinBasePath('/acme/', '/'), '/acme/')
  assert.equal(joinBasePath('/acme/', ''), '/acme/')
  assert.equal(joinBasePath('/acme/', '/?chat=3'), '/acme/?chat=3')
  assert.equal(joinBasePath('/acme/', '?chat=3'), '/acme/?chat=3')
  assert.equal(joinBasePath('/acme', 'sw.js'), '/acme/sw.js')
  // Routes that look like the base are still app paths.
  assert.equal(joinBasePath('/tickets/', '/tickets/1'), '/tickets/tickets/1')
  // Other sites are left alone.
  assert.equal(joinBasePath('/acme/', 'https://github.com/x'), 'https://github.com/x')
  assert.equal(joinBasePath('/acme/', '//cdn.example.com/x'), '//cdn.example.com/x')
})

test('takes the base off site paths', () => {
  assert.equal(stripBasePath('/acme/', '/acme/tickets/1'), '/tickets/1')
  assert.equal(stripBasePath('/acme/', '/acme/'), '/')
  assert.equal(stripBasePath('/acme/', '/acme'), '/')
  assert.equal(stripBasePath('/acme/', '/acmeish/x'), '/acmeish/x')
})

test('scopes cookies to the base', () => {
  assert.equal(cookiePathFor('/acme/'), '/acme')
  assert.equal(cookiePathFor('/teams/acme'), '/teams/acme')
  assert.equal(basePathLabel('/teams/acme.co/'), 'teams-acme-co')
  assert.equal(sessionCookieNameFor('/acme/'), 'nuxt-auth-session-acme')
  assert.equal(sessionCookieNameFor('/teams/acme/'), 'nuxt-auth-session-teams-acme')
  assert.notEqual(sessionCookieNameFor('/acme/'), sessionCookieNameFor('/beta/'))
})

test('builds absolute links from the canonical origin and the base', () => {
  assert.equal(
    absoluteSiteUrl('https://tenzi.example.com', '/acme/', '/auth/register?invite=x'),
    'https://tenzi.example.com/acme/auth/register?invite=x',
  )
  assert.equal(absoluteSiteUrl('https://tenzi.example.com/', '/acme/'), 'https://tenzi.example.com/acme/')
})

test('reads NUXT_SITE_URL as an origin', () => {
  assert.deepEqual(parseSiteUrl('', '/'), { origin: null, problem: null })
  assert.deepEqual(parseSiteUrl('https://tickets.example.com', '/'), {
    origin: 'https://tickets.example.com',
    problem: null,
  })
  assert.deepEqual(parseSiteUrl('https://tickets.example.com/', '/'), {
    origin: 'https://tickets.example.com',
    problem: null,
  })
  assert.deepEqual(parseSiteUrl('https://tenzi.example.com/acme', '/acme/'), {
    origin: 'https://tenzi.example.com',
    problem: null,
  })
  assert.deepEqual(parseSiteUrl('https://tenzi.example.com/acme/', '/acme/'), {
    origin: 'https://tenzi.example.com',
    problem: null,
  })
  const wrongPath = parseSiteUrl('https://tenzi.example.com/other', '/acme/')
  assert.equal(wrongPath.origin, 'https://tenzi.example.com')
  assert.match(wrongPath.problem ?? '', /ignored/)
  assert.equal(parseSiteUrl('not a url', '/').origin, null)
  assert.equal(parseSiteUrl('ftp://x.example.com', '/').origin, null)
})

test('GitHub link translation understands a base path', () => {
  const site = 'https://tenzi.example.com/acme/'
  const mappings = [
    {
      taskId: 42,
      projectKey: 'OPS',
      taskNumber: 7,
      githubUrl: 'https://github.com/team/infra/issues/12',
      comments: [],
    },
  ]
  const local = 'https://tenzi.example.com/acme/projects/OPS/7'
  assert.equal(translateSyncedLinks(local, site, mappings, 'github'), mappings[0]!.githubUrl)
  assert.equal(
    translateSyncedLinks('https://tenzi.example.com/acme/projects/OPS?task=42', site, mappings, 'github'),
    mappings[0]!.githubUrl,
  )
  assert.equal(translateSyncedLinks(mappings[0]!.githubUrl, site, mappings, 'tenzi'), local)
  // Another workspace on the same host is not this one.
  assert.equal(
    translateSyncedLinks('https://tenzi.example.com/beta/projects/OPS/7', site, mappings, 'github'),
    'https://tenzi.example.com/beta/projects/OPS/7',
  )
  // An origin alone still works as before.
  assert.equal(
    translateSyncedLinks(
      'https://tickets.example.com/projects/OPS/7',
      'https://tickets.example.com',
      mappings,
      'github',
    ),
    mappings[0]!.githubUrl,
  )
})

test('finds the inline scripts a page runs', () => {
  const html = [
    '<script type="importmap">{"imports":{"#entry":"/acme/_nuxt/e.js"}}</script>',
    '<script>window.__NUXT__={}</script>',
    '<script type="module" src="/acme/_nuxt/entry.js"></script>',
    '<script type="application/json" data-nuxt-data="nuxt-app" id="__NUXT_DATA__">[{"a":1}]</script>',
    "<script type='module'>import('x')</script>",
    '<script type="text/javascript">a()</script>',
    '<script id="color" data-x>b()</script >',
  ].join('')
  assert.deepEqual(inlineScripts(html), [
    '{"imports":{"#entry":"/acme/_nuxt/e.js"}}',
    'window.__NUXT__={}',
    "import('x')",
    'a()',
    'b()',
  ])
})

test('builds the Content-Security-Policy', () => {
  const policy = contentSecurityPolicy({ scriptHashes: ["'sha256-abc='"] })
  assert.match(policy, /script-src 'self' 'sha256-abc='(;|$)/)
  assert.match(policy, /object-src 'none'/)
  assert.match(policy, /base-uri 'self'/)
  assert.match(policy, /frame-ancestors 'self'/)
  assert.match(policy, /frame-src 'none'/)
  assert.doesNotMatch(policy, /unsafe-eval/)
  assert.doesNotMatch(policy, /script-src[^;]*unsafe-inline/)
  const turnstile = contentSecurityPolicy({ scriptHashes: [], captcha: 'turnstile' })
  assert.match(turnstile, /script-src 'self' https:\/\/challenges\.cloudflare\.com/)
  assert.match(turnstile, /frame-src https:\/\/challenges\.cloudflare\.com/)
  assert.equal(parseCspMode(undefined), 'enforce')
  assert.equal(parseCspMode(''), 'enforce')
  assert.equal(parseCspMode('Report-Only'), 'report-only')
  assert.equal(parseCspMode('off'), 'off')
})

test('push links keep their query and hash, without the base path', () => {
  assert.equal(appPathOf('https://example.com/acme/paging?page=pg_1', '/acme'), '/paging?page=pg_1')
  assert.equal(appPathOf('https://example.com/paging?page=pg_1#x', '/'), '/paging?page=pg_1#x')
  assert.equal(appPathOf('https://example.com/acme', '/acme/'), '/')
  assert.equal(appPathOf('https://example.com/acmex/tickets/1', '/acme'), '/acmex/tickets/1')
})
