package com.cubevg.navbridge

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/** Phone notifications for when the watch needs the user: NavMap not opened, or not installed. */
object Alerts {
    private const val CHANNEL = "watch"
    private const val TRIAL_CHANNEL = "trial"
    private const val ID = 1
    private const val TRIAL_ID = 2

    fun createChannel(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(CHANNEL, "Watch reminders", NotificationManager.IMPORTANCE_HIGH)
        channel.description = "When NavMap on your watch needs a button press"
        nm.createNotificationChannel(channel)
        val trial = NotificationChannel(TRIAL_CHANNEL, "NavMap trial", NotificationManager.IMPORTANCE_DEFAULT)
        trial.description = "Two days before the NavMap trial ends, one day before, and when it has ended"
        nm.createNotificationChannel(trial)
    }

    /** The 2-day, 1-day and ended reminder. Tapping opens NavBridge; the action opens the store. */
    fun trialReminder(context: Context, kind: String): Boolean {
        if (Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return false
        }
        val sell = StoreLinks.canSell(context)
        val price = context.getString(R.string.price_once)
        val (title, text) = when (kind) {
            "2d" -> "2 days left in your NavMap trial" to if (sell) "Unlock once for $price and keep it for good. No subscription." else "The watch app locks when the trial ends."
            "ended" -> "Your NavMap trial has ended" to if (sell) "Unlock NavMap in the Connect IQ Store, then reopen it." else "The watch app is locked."
            else -> "Last day of your NavMap trial" to if (sell) "Unlock once for $price and keep it for good." else "The watch app locks tomorrow."
        }
        val open = PendingIntent.getActivity(
            context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val unlock = PendingIntent.getActivity(
            context, 2, Intent(Intent.ACTION_VIEW, android.net.Uri.parse(StoreLinks.APP_URL))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val builder = NotificationCompat.Builder(context, TRIAL_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_nav)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
        if (sell) builder.addAction(0, context.getString(R.string.unlock_navmap), unlock)
        NotificationManagerCompat.from(context).notify(TRIAL_ID, builder.build())
        return true
    }

    fun clearTrial(context: Context) = NotificationManagerCompat.from(context).cancel(TRIAL_ID)

    fun openOnWatch(context: Context) = post(
        context,
        "Open NavMap on your watch",
        "For a long ride, open NavMap from the watch's app list before starting Google Maps. " +
            "If the watch asks to open it, press START for a short look; the watch may close a phone-opened NavMap.",
        retry = true,
    )

    fun watchClosed(context: Context) = post(
        context,
        "NavMap closed on the watch",
        "Open NavMap from the watch's app list, then return to Google Maps. " +
            "The phone prompt is only a shortcut and the watch can close it.",
        retry = true,
    )

    fun notInstalled(context: Context) = post(
        context,
        "NavMap isn't on your watch",
        "Install NavMap on the watch, then start navigation again.",
        retry = false,
    )

    fun clear(context: Context) = NotificationManagerCompat.from(context).cancel(ID)

    @SuppressLint("MissingPermission")
    private fun post(context: Context, title: String, text: String, retry: Boolean) {
        if (Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val open = PendingIntent.getActivity(
            context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val builder = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_nav)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
        if (retry) {
            val again = PendingIntent.getBroadcast(
                context, 1, Intent(context, ActionReceiver::class.java).setAction(ActionReceiver.RETRY), PendingIntent.FLAG_IMMUTABLE,
            )
            builder.addAction(0, "Try again", again)
        }
        NotificationManagerCompat.from(context).notify(ID, builder.build())
    }
}

class ActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            RETRY -> NavSession.retryOpen()
            TRIAL_CHECK -> TrialState.check(context)
        }
    }

    companion object {
        const val RETRY = "com.cubevg.navbridge.RETRY"
        const val TRIAL_CHECK = "com.cubevg.navbridge.TRIAL_CHECK"
    }
}
