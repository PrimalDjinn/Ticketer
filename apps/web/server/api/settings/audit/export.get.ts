/** Settings → Audit log → Export CSV: every entry matching the current filters (up to 10,000). Admins only. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const query = await getValidatedQuery(event, auditQuery.parse)
  const csv = await auditCsv(query)
  setResponseHeaders(event, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="audit-log-${new Date().toISOString().slice(0, 10)}.csv"`,
    'cache-control': 'no-store',
  })
  return csv
})
