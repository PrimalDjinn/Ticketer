package llc.chiba.tenzi.push

import android.app.ActivityManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/** Shows a push from Ticketer (title, body, link, server, tag) and opens the app at the link when tapped. */
internal object PushNotifications {
    const val CHANNEL = "tenzi.notifications"
    const val EXTRA_LINK = "llc.chiba.tenzi.push.LINK"
    const val EXTRA_SERVER = "llc.chiba.tenzi.push.SERVER"

    /** While the app is in front, its realtime connection already shows the notification. */
    private fun inForeground(): Boolean {
        val info = ActivityManager.RunningAppProcessInfo()
        ActivityManager.getMyMemoryState(info)
        return info.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
    }

    private fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java)
        if (manager.getNotificationChannel(CHANNEL) != null) return
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, "Notifications", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Mentions, replies and assignments from your workspaces"
            },
        )
    }

    fun show(context: Context, data: Map<String, String>) {
        val title = data["title"]?.take(100) ?: return
        if (inForeground()) return
        val body = data["body"]?.take(500)
        val link = data["link"]
        val tag = data["tag"] ?: link ?: title
        ensureChannel(context)

        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
            addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            if (link != null && link.startsWith("/")) putExtra(EXTRA_LINK, link)
            data["server"]?.let { putExtra(EXTRA_SERVER, it) }
        }
        val pending = launch?.let {
            PendingIntent.getActivity(
                context,
                tag.hashCode(),
                it,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(context.applicationInfo.icon)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setAutoCancel(true)
            .apply { if (pending != null) setContentIntent(pending) }
            .build()
        try {
            NotificationManagerCompat.from(context).notify(tag, 0, notification)
        } catch (_: SecurityException) {
            // Notifications are turned off for the app.
        }
    }
}
