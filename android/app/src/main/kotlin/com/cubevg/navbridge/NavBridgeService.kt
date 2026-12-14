package com.cubevg.navbridge

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/**
 * Keeps NavBridge's process alive and online while a ride is on and the phone is in a pocket. A foreground service
 * is the Android-supported way to do that, and its notification shows a ride is on, so it runs only then: it starts
 * when navigation starts or NavMap asks for turns, and stops itself once neither has happened for [IDLE_STOP_MS].
 *
 * Android lets it start from the background because the system binds NavBridge's notification listener, which also
 * keeps the process alive between rides.
 */
class NavBridgeService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private var idleSince = 0L
    private val idleCheck = object : Runnable {
        override fun run() {
            val now = SystemClock.elapsedRealtime()
            if (NavSession.busy) {
                idleSince = 0L
            } else if (idleSince == 0L) {
                idleSince = now
            } else if (now - idleSince >= IDLE_STOP_MS) {
                DebugLog.log("No ride for ${IDLE_STOP_MS / 60_000} minutes: the ride notification goes")
                stopSelf()
                return
            }
            main.postDelayed(this, CHECK_MS)
        }
    }

    override fun onCreate() {
        super.onCreate()
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(CHANNEL, getString(R.string.service_channel), NotificationManager.IMPORTANCE_LOW)
            channel.description = getString(R.string.service_text)
            channel.setShowBadge(false)
            nm.createNotificationChannel(channel)
        }
        startForeground(ID, notification())
        main.post(idleCheck)
    }

    override fun onDestroy() {
        main.removeCallbacks(idleCheck)
        super.onDestroy()
    }

    // Not restarted after Android kills it: the next navigation notification or poll starts it again, mid-ride or not.
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_NOT_STICKY

    override fun onBind(intent: Intent?): IBinder? = null

    private fun notification() = NotificationCompat.Builder(this, CHANNEL)
        .setSmallIcon(R.drawable.ic_stat_nav)
        .setContentTitle(getString(R.string.service_title))
        .setContentText(getString(R.string.service_text))
        .setContentIntent(
            PendingIntent.getActivity(
                this, 0, Intent(this, MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            ),
        )
        .setOngoing(true)
        .setSilent(true)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setCategory(NotificationCompat.CATEGORY_SERVICE)
        .build()

    companion object {
        private const val CHANNEL = "service"
        private const val ID = 3
        private const val CHECK_MS = 30_000L

        /** Long enough to ride through a reroute or a stop between two navigations. */
        const val IDLE_STOP_MS = 3 * 60_000L

        fun start(context: Context) {
            try {
                ContextCompat.startForegroundService(context, Intent(context, NavBridgeService::class.java))
            } catch (e: Exception) {
                DebugLog.log("Couldn't start the foreground service: $e")
            }
        }
    }
}
