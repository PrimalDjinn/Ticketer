import type { H3Event } from 'h3'
import { and, eq } from 'drizzle-orm'
import { deriveSecret } from 'nuxt/server'
import { z } from 'zod'
import { db, schema } from 'hub:db'
import { PAGE_LINK_TTL_MS, signPageLink, verifyPageLink, type LinkAction, type PageLinkParams } from './codes'

/**
 * Signed acknowledge and resolve links, for channels without buttons of their own (ntfy, browser and phone push):
 * `/p/<page id>/<action>?d=<delivery id>&e=<expiry>&t=<signature>`. The signature is an HMAC under a key derived from
 * the app secret, over the page, the delivery, the action and the expiry (24 hours), so a link can't be moved to
 * another page or action. Each works once. Opening one shows a confirmation page; only its POST acts, so a link
 * preview or a prefetch can't acknowledge anything.
 */
let key: Promise<Uint8Array> | undefined

function linkKey() {
  // The label keeps the project's former name: changing it would change the derived key.
  key ??= deriveSecret('ticketer:page-links').then(
    (hex) => new Uint8Array(hex.match(/../g)!.map((b) => parseInt(b, 16))),
  )
  key.catch(() => (key = undefined))
  return key
}

export async function pageActionUrl(event: H3Event, pageId: string, deliveryId: string, action: LinkAction) {
  const exp = Math.floor((Date.now() + PAGE_LINK_TTL_MS) / 1000)
  const t = await signPageLink(await linkKey(), { pageId, deliveryId, action, exp })
  return publicUrl(event, `/p/${pageId}/${action}?${new URLSearchParams({ d: deliveryId, e: String(exp), t })}`)
}

export async function pageLinkValid(p: PageLinkParams, signature: string) {
  return verifyPageLink(await linkKey(), p, signature)
}

/** Marks a link used; false when it was used before. */
export async function usePageLink(deliveryId: string, action: LinkAction) {
  const [row] = await db
    .insert(schema.pageLinkUses)
    .values({ key: `${deliveryId}:${action}`, usedAt: new Date() })
    .onConflictDoNothing()
    .returning()
  return !!row
}

export async function pageLinkUsed(deliveryId: string, action: LinkAction) {
  return !!(await db.query.pageLinkUses.findFirst({ where: eq(schema.pageLinkUses.key, `${deliveryId}:${action}`) }))
}

const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/** A small standalone page for the link: no app, no scripts, works from any phone's browser. */
export function pageLinkHtml(input: {
  title: string
  text: string
  appName: string
  form?: { action: string; fields: Record<string, string>; button: string }
  openUrl?: string
}) {
  const fields = input.form
    ? Object.entries(input.form.fields)
        .map(([k, v]) => `<input type="hidden" name="${escape(k)}" value="${escape(v)}">`)
        .join('')
    : ''
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${escape(input.title)} · ${escape(input.appName)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.25rem;color:#18181b;line-height:1.5}h1{font-size:1.25rem}button{font:inherit;padding:.6rem 1.2rem;border-radius:.5rem;border:0;background:#18181b;color:#fff;cursor:pointer}a{color:inherit}@media(prefers-color-scheme:dark){body{background:#18181b;color:#f4f4f5}button{background:#f4f4f5;color:#18181b}}</style>
</head><body><h1>${escape(input.title)}</h1><p>${escape(input.text)}</p>
${input.form ? `<form method="post" action="${escape(input.form.action)}">${fields}<button type="submit">${escape(input.form.button)}</button></form>` : ''}
${input.openUrl ? `<p><a href="${escape(input.openUrl)}">Open ${escape(input.appName)}</a></p>` : ''}
</body></html>`
}

const linkParams = z.object({ id: z.string().regex(/^pg_[0-9a-z]{26}$/), action: z.enum(LINK_ACTIONS) })
const linkQuery = z.object({
  d: z.string().regex(/^[0-9A-Z]{26}$/),
  e: z.coerce.number().int().positive(),
  t: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/),
})
const ACTION_TEXT: Record<LinkAction, { verb: string; done: string }> = {
  ack: { verb: 'Acknowledge', done: 'Acknowledged' },
  resolve: { verb: 'Resolve', done: 'Resolved' },
}

/**
 * `/p/<page>/<action>`: GET shows what the link does and a button; POST (the button, an ntfy action, a push
 * notification's action) does it, once. Acts as the person the page was sent to, or as whoever is signed in; without
 * a session only when admins allow **Acknowledge without signing in**. Answers HTML, or JSON when asked.
 */
export async function handlePageLink(event: H3Event, method: 'GET' | 'POST') {
  const wantsJson = (getHeader(event, 'accept') ?? '').includes('application/json')
  const appName = brandName(await readBranding(), event)
  const answer = (status: number, title: string, text: string, extra: { form?: boolean; ok?: boolean } = {}) => {
    setResponseStatus(event, status)
    setHeader(event, 'cache-control', 'no-store')
    setHeader(event, 'referrer-policy', 'no-referrer')
    if (wantsJson) return { ok: extra.ok ?? status < 400, message: text }
    setHeader(event, 'content-type', 'text/html; charset=utf-8')
    const self = getRequestURL(event)
    return pageLinkHtml({
      title,
      text,
      appName,
      openUrl: publicUrl(event, '/'),
      ...(extra.form
        ? { form: { action: `${self.pathname}${self.search}`, fields: {}, button: title.replace(/\?$/, '') } }
        : {}),
    })
  }
  const p = linkParams.safeParse(getRouterParams(event))
  const q = linkQuery.safeParse(getQuery(event))
  if (!p.success || !q.success) return answer(400, 'This link isn’t complete', 'Open the page in Tenzi instead.')
  const { id, action } = p.data
  const { d, e, t } = q.data
  if (!(await pageLinkValid({ pageId: id, deliveryId: d, action, exp: e }, t)))
    return answer(403, 'This link has expired', 'Links in pages work for 24 hours. Open the page in Tenzi instead.')
  const [page, delivery] = await Promise.all([
    db.query.pages.findFirst({ where: eq(schema.pages.id, id) }),
    db.query.pageDeliveries.findFirst({
      where: and(eq(schema.pageDeliveries.id, d), eq(schema.pageDeliveries.pageId, id)),
    }),
  ])
  if (!page || !delivery) return answer(404, 'This page no longer exists', 'It may have been deleted.')
  const { personal } = await readPagingSettings()
  const session = await getUserSession(event)
  const signedIn = session.user ? await pageResponder(session.user.id) : null
  const recipient = await pageResponder(delivery.userId)
  const actor = signedIn?.canAct ? signedIn : personal.linksWithoutSignIn && recipient?.canAct ? recipient : null
  const view = await buildPageView(event, page, 'minimal')
  const what = view ? pageMessage(view, 'page').headline : 'A page'
  const text = ACTION_TEXT[action]

  if (await pageLinkUsed(d, action))
    return answer(410, 'This link was used already', `${what}. Open Tenzi to see where the page is.`)
  if (!actor) {
    if (signedIn && !signedIn.canAct) return answer(403, 'Viewers can’t do this', 'Ask an admin or a member.')
    return answer(401, 'Sign in first', `Sign in to ${appName}, then open this link again.`)
  }
  if (method === 'GET') {
    if (page.state === 'resolved' || (action === 'ack' && page.state === 'acknowledged')) {
      const done = await alreadyDoneMessage(page.id)
      return answer(200, done, what)
    }
    return answer(200, `${text.verb} this page?`, `${what}. You act as ${actor.name}.`, { form: true })
  }
  // POST: refuse forms posted from other sites. ntfy and the service worker send no Origin, or this site's.
  const origin = getHeader(event, 'origin')
  if (origin && origin !== 'null' && origin !== publicOrigin(event) && origin !== getRequestURL(event).origin)
    return answer(403, 'Not allowed', 'Open the link itself to act on the page.')
  if (!(await usePageLink(d, action))) return answer(410, 'This link was used already', `${what}.`)
  const result = await actOnPage(event, page.id, action, { id: actor.id, name: actor.name }, 'link')
  return answer(result.ok ? 200 : 409, result.ok ? text.done : 'Nothing to do', result.message, { ok: result.ok })
}

async function alreadyDoneMessage(pageId: string) {
  const result = await pageAlreadyDone(pageId)
  return result.message.replace(/\.$/, '')
}
