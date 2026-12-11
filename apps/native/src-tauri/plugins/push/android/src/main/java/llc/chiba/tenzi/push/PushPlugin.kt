package llc.chiba.tenzi.push

import android.app.Activity
import android.content.Intent
import android.webkit.WebView
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import org.unifiedpush.android.connector.UnifiedPush

@InvokeArg
class RegisterArgs {
    var vapid: String? = null
}

/**
 * Registers the phone for pushes and hands the app the push the person tapped. FCM first, when this build has a
 * Firebase configuration and Google Play services answer; otherwise UnifiedPush, when a distributor is installed.
 */
@TauriPlugin
class PushPlugin(private val activity: Activity) : Plugin(activity) {
    private var opened: JSObject? = null

    override fun load(webView: WebView) {
        super.load(webView)
        activity.intent?.let { remember(it) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        remember(intent)
    }

    private fun remember(intent: Intent) {
        val link = intent.getStringExtra(PushNotifications.EXTRA_LINK) ?: return
        opened = JSObject().apply {
            put("link", link)
            intent.getStringExtra(PushNotifications.EXTRA_SERVER)?.let { put("server", it) }
        }
        intent.removeExtra(PushNotifications.EXTRA_LINK)
    }

    @Command
    fun takeOpened(invoke: Invoke) {
        val value = opened
        opened = null
        if (value == null) invoke.resolve() else invoke.resolve(value)
    }

    @Command
    fun register(invoke: Invoke) {
        val args = invoke.parseArgs(RegisterArgs::class.java)
        if (FirebaseApp.getApps(activity).isNotEmpty()) {
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                val token = if (task.isSuccessful) task.result else null
                if (token != null) {
                    PushState.saveFcmToken(activity, token)
                    invoke.resolve(JSObject().apply {
                        put("provider", "fcm")
                        put("token", token)
                    })
                } else {
                    // No Google Play services (or no network yet): try UnifiedPush.
                    registerUnifiedPush(invoke, args.vapid)
                }
            }
            return
        }
        registerUnifiedPush(invoke, args.vapid)
    }

    private fun registerUnifiedPush(invoke: Invoke, vapid: String?) {
        if (UnifiedPush.getDistributors(activity).isEmpty()) {
            invoke.resolve()
            return
        }
        UnifiedPush.tryUseCurrentOrDefaultDistributor(activity) { success ->
            if (!success) {
                invoke.resolve()
                return@tryUseCurrentOrDefaultDistributor
            }
            UnifiedPush.register(activity, vapid = vapid)
            // The endpoint arrives in TenziUnifiedPushService; until then the app asks again.
            val endpoint = PushState.endpoint(activity)
            invoke.resolve(JSObject().apply {
                put("provider", "unifiedpush")
                put("token", endpoint?.first)
                put("p256dh", endpoint?.second)
                put("auth", endpoint?.third)
            })
        }
    }

    @Command
    fun unregister(invoke: Invoke) {
        if (PushState.endpoint(activity) != null) UnifiedPush.unregister(activity)
        PushState.clearEndpoint(activity)
        invoke.resolve()
    }
}
