package llc.chiba.tenzi.push

import android.content.Context

/** What the services learn while the app may not be running: the current FCM token and UnifiedPush endpoint. */
internal object PushState {
    private const val PREFS = "tenzi.push"

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun saveFcmToken(context: Context, token: String) = prefs(context).edit().putString("fcm", token).apply()

    fun fcmToken(context: Context): String? = prefs(context).getString("fcm", null)

    fun saveEndpoint(context: Context, url: String, p256dh: String?, auth: String?) =
        prefs(context).edit().putString("up.url", url).putString("up.p256dh", p256dh).putString("up.auth", auth).apply()

    fun clearEndpoint(context: Context) = prefs(context).edit().remove("up.url").remove("up.p256dh").remove("up.auth").apply()

    fun endpoint(context: Context): Triple<String, String?, String?>? {
        val p = prefs(context)
        val url = p.getString("up.url", null) ?: return null
        return Triple(url, p.getString("up.p256dh", null), p.getString("up.auth", null))
    }
}
