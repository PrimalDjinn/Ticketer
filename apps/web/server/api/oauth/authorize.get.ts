import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** What the consent page shows: the client or app asking, the scopes, and whether this person may approve. */
export default defineEventHandler(async (event) => {
  const user = await requireMember(event)
  const input = await getValidatedQuery(event, authorizeQuery.parse)
  const { client, requested } = await checkAuthorizeRequest(input)
  const role = await currentRole(user.id)
  const installed = client.type === 'app' ? await db.query.apps.findFirst({ where: eq(schema.apps.manifestUrl, client.id) }) : null
  return {
    client: { type: client.type, name: client.name, homepage: client.homepage, icon: client.icon, redirectHost: new URL(input.redirect_uri).host },
    app: client.manifest
      ? {
          description: client.manifest.description,
          scopes: client.manifest.scopes,
          webhook: client.manifest.webhook ? { events: client.manifest.webhook.events, includeNotes: client.manifest.webhook.includeNotes, includeEmails: client.manifest.webhook.includeEmails } : null,
          extensions: client.manifest.extensions,
          bot: client.manifest.bot,
          installed: !!installed,
        }
      : null,
    requested: client.type === 'native' ? [] : requested,
    allScopes: API_SCOPES,
    // The desktop and mobile apps: anyone with an account. Assistants act as someone on the team; installing an app
    // is an admin's call.
    allowed: client.type === 'native' ? !!role : client.type === 'app' ? role === 'admin' : !!role && role !== 'external',
  }
})
