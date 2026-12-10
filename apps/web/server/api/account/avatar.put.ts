import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Uploads a profile picture (multipart field `file`: PNG, JPEG or WebP, at most 2 MB), replacing the old one. */
export default defineEventHandler(async (event) => {
  const session = await requireMember(event)
  const form = await readFormData(event).catch(() => {
    throw createError({ status: 400, message: 'Send the picture as multipart/form-data in the field "file"' })
  })
  const file = form.get('file')
  if (!file || typeof file === 'string' || !file.size) throw createError({ status: 400, message: 'Choose a picture' })
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, session.id) })
  if (!user) throw createError({ status: 404, message: 'Account not found' })
  const avatarKey = await setAvatar(user, file)
  const updated = { ...user, avatarKey }
  await refreshSessionUser(event, updated)
  return toPublicUser(updated)
})
