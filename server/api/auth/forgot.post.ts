import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, schema } from 'hub:db'

const body = z.object({ email: z.string().trim().toLowerCase().max(320) })

export default defineEventHandler(async (event) => {
  const { email } = await readValidatedBody(event, body.parse)
  // Per email (whether or not an account uses it, so the answer gives nothing away) and per address: no mail bombing.
  await limitAttempts(event, [authLimit('forgotEmail', await emailKey(email)), authLimit('forgotAddress', clientAddressKey(event))])
  await requireCaptcha(event)
  const user = await db.query.users.findFirst({ where: eq(schema.users.email, email) })

  // Always answer the same way so the endpoint cannot be used to discover accounts.
  if (user && !user.isGuest) {
    const token = randomToken()
    await db.insert(schema.passwordResets).values({
      userId: user.id,
      tokenHash: await sha256(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    })
    const link = `${siteOrigin(event)}/auth/reset/${token}`
    const sending = sendMail(event, { to: email, subject: `Reset your ${brandName(await readBranding(), event)} password`, ...(await passwordResetMail(link)) }).catch(
      (error) => useLogger('mail').error('password reset mail failed', error),
    )
    event.waitUntil(sending)
  }
  return { ok: true }
})
