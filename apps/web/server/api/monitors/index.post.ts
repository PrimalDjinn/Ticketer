import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const input = await readValidatedBody(event, monitorBody.parse)
  await checkMonitorUrl(input.url)
  const { headers, ...rest } = input
  const [row] = await db
    .insert(schema.monitors)
    .values({ ...rest, headers: headers && Object.keys(headers).length ? await encryptSecret(JSON.stringify(headers)) : null, nextCheckAt: new Date() })
    .returning()
  await audit(event, 'monitor.created', { type: 'monitor', id: row!.id, name: row!.name }, monitorAuditView(row!))
  const [dto] = await toMonitorDTOs([(await db.query.monitors.findFirst({ where: eq(schema.monitors.id, row!.id) }))!])
  return dto
})
