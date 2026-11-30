/** Check now, without changing the monitor's state: what would a check say? Admins. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const input = await readValidatedBody(event, monitorBody.parse)
  await checkMonitorUrl(input.url)
  return runCheck({ ...input, headers: input.headers && Object.keys(input.headers).length ? await encryptSecret(JSON.stringify(input.headers)) : null })
})
