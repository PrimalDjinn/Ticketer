import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Replaces a monitor's settings; its state and history stay. `headers` absent keeps the stored ones. */
export default defineEventHandler(async (event) => {
  const user = await requireAdmin(event)
  const { id } = await getValidatedRouterParams(event, monitorParams.parse)
  const input = await readValidatedBody(event, monitorBody.parse)
  await checkMonitorUrl(input.url)
  const { headers, ...rest } = input
  const before = await db.query.monitors.findFirst({ where: eq(schema.monitors.id, id) })
  // Only a changed interval is checked against the plan, so monitors set up before a plan change stay editable.
  if (before && before.intervalSec !== input.intervalSec) await assertMonitorInterval(event, input.intervalSec)
  const [row] = await db
    .update(schema.monitors)
    .set({ ...rest, ...(headers !== undefined ? { headers: Object.keys(headers).length ? await encryptSecret(JSON.stringify(headers)) : null } : {}), nextCheckAt: new Date() })
    .where(eq(schema.monitors.id, id))
    .returning()
  if (!row) throw createError({ status: 404, message: 'Monitor not found' })
  const changes = auditChanges(before ? monitorAuditView(before) : null, monitorAuditView(row))
  if (changes.changed?.length) await audit(event, 'monitor.updated', { type: 'monitor', id, name: row.name }, changes)
  return (await toMonitorDTOs([row], user.id))[0]
})
