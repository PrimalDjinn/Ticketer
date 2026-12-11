import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const body = authorizeQuery.extend({
  approve: z.boolean(),
  /** For assistants: the scopes this person chose (a subset of all scopes). Apps get their manifest's scopes. */
  scopes: z.array(z.enum(API_SCOPES)).max(API_SCOPES.length).default([]),
})

/** Approve or deny: answers the URL to send the browser back to, with a code or `error=access_denied`. */
export default defineEventHandler(async (event) => {
  const user = await requireMember(event)
  const input = await readValidatedBody(event, body.parse)
  const { client } = await checkAuthorizeRequest(input)
  if (!input.approve) return { redirect: clientRedirect(event, input, { error: 'access_denied', error_description: 'The person declined' }) }

  if (client.type === 'native') {
    // The desktop and mobile apps: anyone with an account, with the access they have in the browser.
    if (!(await currentRole(user.id))) throw createError({ status: 403, message: 'This account can’t sign in to the app' })
    const code = await newAuthorizationCode(input, { userId: user.id, scopes: [NATIVE_APP.scope] })
    await audit(event, 'oauth.authorized', { type: 'oauth_client', id: client.id, name: client.name }, { client: client.name, scopes: [NATIVE_APP.scope] })
    return { redirect: clientRedirect(event, input, { code }) }
  }
  if (!(await apiTokensEnabled())) throw createError({ status: 403, message: 'An admin has turned off access tokens, so nothing can be connected' })

  const role = await currentRole(user.id)
  if (client.type === 'app') {
    if (role !== 'admin') throw createError({ status: 403, message: 'Only admins can install apps' })
    let app = await db.query.apps.findFirst({ where: eq(schema.apps.manifestUrl, client.id) })
    if (app && !app.enabled) throw createError({ status: 409, message: 'This app is installed but turned off. Turn it on in Settings → Apps first.' })
    if (app) app = await refreshAppManifest(app)
    else app = (await installApp(event, { kind: 'shared', manifest: client.manifest!, manifestUrl: client.id, installedById: user.id })).app
    const code = await newAuthorizationCode(input, { userId: user.id, scopes: app.scopes, appId: app.id })
    await audit(event, 'oauth.authorized', { type: 'app', id: app.id, name: app.name }, { client: app.name, scopes: app.scopes })
    return { redirect: clientRedirect(event, input, { code }) }
  }

  if (!role || role === 'external') throw createError({ status: 403, message: 'Only people on the team can connect apps' })
  if (!input.scopes.length) throw createError({ status: 400, message: 'Choose at least one thing it may do' })
  const code = await newAuthorizationCode(input, { userId: user.id, scopes: [...new Set(input.scopes)] })
  await audit(event, 'oauth.authorized', { type: 'oauth_client', id: client.id, name: client.name }, { client: client.name, scopes: [...new Set(input.scopes)] })
  return { redirect: clientRedirect(event, input, { code }) }
})
