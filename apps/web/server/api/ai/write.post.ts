/** Draft a reply, or rework text in the composer. Admins and members. */
export default defineEventHandler(async (event) => {
  const user = await requireStaff(event)
  const input = await readValidatedBody(event, writingBody.parse)
  return write(event, user, input)
})
