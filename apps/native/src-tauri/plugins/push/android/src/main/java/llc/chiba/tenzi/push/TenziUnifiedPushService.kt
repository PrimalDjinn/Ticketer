package llc.chiba.tenzi.push

import org.json.JSONObject
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

/** UnifiedPush: the distributor hands over the endpoint and, later, each message (decrypted by the connector). */
class TenziUnifiedPushService : PushService() {
    override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) {
        PushState.saveEndpoint(this, endpoint.url, endpoint.pubKeySet?.pubKey, endpoint.pubKeySet?.auth)
    }

    override fun onMessage(message: PushMessage, instance: String) {
        val json = try {
            JSONObject(String(message.content, Charsets.UTF_8))
        } catch (_: Exception) {
            return
        }
        val data = mutableMapOf<String, String>()
        for (key in listOf("title", "body", "link", "server", "tag")) {
            if (json.has(key) && !json.isNull(key)) data[key] = json.getString(key)
        }
        PushNotifications.show(this, data)
    }

    override fun onRegistrationFailed(reason: FailedReason, instance: String) {
        PushState.clearEndpoint(this)
    }

    override fun onUnregistered(instance: String) {
        PushState.clearEndpoint(this)
    }
}
