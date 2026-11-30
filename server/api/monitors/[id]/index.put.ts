import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Replaces a monitor's settings; its state and history stay. `headers` absent keeps the stored ones. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, monitorParams.parse)
  const input = await readValidatedBody(event, monitorBody.parse)
  await checkMonitorUrl(input.url)
  const { headers, ...rest } = input
  const [row] = await db
    .update(schema.monitors)
    .set({ ...rest, ...(headers !== undefined ? { headers: Object.keys(headers).length ? await encryptSecret(JSON.stringify(headers)) : null } : {}), nextCheckAt: new Date() })
    .where(eq(schema.monitors.id, id))
    .returning()
  if (!row) throw createError({ status: 404, message: 'Monitor not found' })
  return (await toMonitorDTOs([row]))[0]
})
