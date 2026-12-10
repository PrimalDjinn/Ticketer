import { eq } from 'drizzle-orm'
import { db, schema } from 'hub:db'

/** Account > Paging: my preferences, my channels, and what this site offers. Team only. */
export default defineEventHandler(async (event) => {
  const user = await requireInternal(event)
  const role = user.role as 'admin' | 'member' | 'viewer'
  const [{ prefs, isDefault }, rows, browsers, phones, bot, settings] = await Promise.all([
    readPrefs(user.id, role),
    channelsOf(user.id),
    db
      .select({ id: schema.pushSubscriptions.id })
      .from(schema.pushSubscriptions)
      .where(eq(schema.pushSubscriptions.userId, user.id)),
    devicesOf(user.id),
    telegramConfig(),
    readPagingSettings(),
  ])
  return {
    prefs,
    isDefault,
    role,
    canAct: role !== 'viewer',
    channels: rows.map(toUserChannelDTO),
    browsers: browsers.length,
    phones: phones.length,
    telegram: { available: !!bot, bot: bot?.username ?? null },
    ntfyServer: settings.personal.ntfyServer,
    personalStandard: settings.personal.personalStandard,
  }
})
