import { blob } from 'hub:blob'
import { z } from 'zod'

const params = z.object({ file: z.string().regex(/^[0-9a-f]{32}\.(png|jpg|webp)$/) })
const TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' } as const

/**
 * Profile pictures. The file name is random and new for every upload, and only appears in responses that already show
 * the person, so knowing the URL is the permission; it never changes, so it can be cached for good.
 */
export default defineEventHandler(async (event) => {
  const { file } = await getValidatedRouterParams(event, params.parse)
  // Managed mode stores new pictures under the workspace prefix; older ones (and self-hosted) have none.
  let pathname = storedBlobPath(`avatars/${file}`)
  let head = await blob.head(pathname).catch(() => null)
  if (!head && pathname !== `avatars/${file}`) {
    pathname = `avatars/${file}`
    head = await blob.head(pathname).catch(() => null)
  }
  if (!head) throw createError({ status: 404, message: 'Not found' })
  setHeaders(event, {
    'content-type': TYPES[file.split('.').pop() as keyof typeof TYPES],
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'",
  })
  return blob.serve(event, pathname)
})
