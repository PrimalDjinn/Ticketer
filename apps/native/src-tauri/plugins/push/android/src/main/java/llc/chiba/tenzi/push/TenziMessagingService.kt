package llc.chiba.tenzi.push

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/** FCM: Ticketer sends data-only messages, so they arrive here even in the background, and the app shows them. */
class TenziMessagingService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        PushNotifications.show(this, message.data)
    }

    override fun onNewToken(token: String) {
        // The app sends it to the server the next time it opens.
        PushState.saveFcmToken(this, token)
    }
}
