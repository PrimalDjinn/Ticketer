import { z } from 'zod'

const body = z.union([
  /** A manifest, pasted or built by the form. Becomes a custom app. */
  z.object({ manifest: z.union([z.string().max(64_000), z.record(z.string(), z.unknown())]) }),
  /** A shared app's manifest URL, installed here without the app's own sign-in flow. */
  z.object({ manifestUrl: z.string().trim().url().max(2000) }),
])

/** Creates an app and answers its token and signing secret: shown once. */
export default defineEventHandler(async (event) => {
  const admin = await requireAdmin(event)
  const input = await readValidatedBody(event, body.parse)
  const fromUrl = 'manifestUrl' in input
  const manifest = fromUrl ? await fetchManifest(input.manifestUrl) : parseManifest(input.manifest)
  const { app, secret } = await installApp(event, { kind: fromUrl ? 'shared' : 'custom', manifest, manifestUrl: fromUrl ? input.manifestUrl : null, installedById: admin.id })
  const { token } = await issueAppToken(app)
  const [dto] = await appsWithBots([app])
  return { app: dto, token, secret }
})
