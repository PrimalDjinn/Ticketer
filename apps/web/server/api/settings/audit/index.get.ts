/** Settings → Audit log: one page of entries (newest first), filtered. Admins only. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const query = await getValidatedQuery(event, auditQuery.parse)
  return listAudit(query)
})
