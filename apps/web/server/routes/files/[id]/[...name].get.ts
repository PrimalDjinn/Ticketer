import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { blob } from 'hub:blob'
import { db, schema } from 'hub:db'

const params = z.object({ id: z.coerce.number().int().positive(), name: z.string().optional() })
const query = z.object({ download: z.stringbool().optional(), t: z.string().max(200).optional() })

// Types a browser may render inline. Everything else downloads, so an uploaded HTML/SVG file can never run script
// on this origin.
const INLINE = /^(image\/(png|jpe?g|gif|webp|avif)|application\/pdf|video\/(mp4|webm|ogg)|audio\/(mpeg|ogg|wav|webm|mp4)|text\/plain)$/
// Types a page could load as code: scripts, modules, style sheets, WebAssembly, and documents that carry script.
const ACTIVE = /^\s*([\w.+-]+\/[\w.+-]*script[\w.+-]*|text\/(css|html|xml)|application\/(json|wasm|xml)|[\w.+-]+\/[\w.-]+\+(json|xml))\s*(;|$)/i

/**
 * Serves an attachment after checking the viewer may see what it is attached to. Blobs are never public: R2 and the
 * filesystem are only reachable through this route.
 */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, params.parse)
  const { download, t } = await getValidatedQuery(event, query.parse)
  const file = await db.query.attachments.findFirst({ where: eq(schema.attachments.id, id) })
  if (!file) throw notFound()

  // Anonymous visitors may download files of public tickets (and of their public replies); everything else needs a
  // session. Roles are re-read from the database so a demotion applies at once.
  // A signed link from the phone app (server/utils/file-links.ts) stands in for the person it was made for.
  const linked = t ? await fileLinkUser(id, t) : null
  if (t && !linked) throw createError({ status: 403, message: 'This download link has expired. Open the file again from the app.' })
  const user = linked ? await withFreshRole(linked) : await optionalTicketViewer(event)
  if (!(await attachmentVisibleTo(user, file))) throw notFound()

  const inline = !download && INLINE.test(file.contentType)
  setHeaders(event, {
    // An upload can claim any type. One a browser could run as a script or style sheet is sent as plain bytes, so with
    // nosniff no page on this host can load it as code (the Content-Security-Policy allows this host's scripts).
    'content-type': ACTIVE.test(file.contentType) ? 'application/octet-stream' : file.contentType,
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    'x-content-type-options': 'nosniff',
    'cache-control': t ? 'private, no-store' : 'private, max-age=3600',
    ...(t && { 'referrer-policy': 'no-referrer' }),
  })
  // Not blob.serve(): it sets the stored type over the one chosen above.
  const data = await blob.get(file.pathname)
  if (!data) throw notFound()
  const bytes = new Uint8Array(await data.arrayBuffer())
  setHeader(event, 'content-length', bytes.byteLength)
  return bytes
})

function notFound() {
  return createError({ status: 404, message: 'File not found' })
}
