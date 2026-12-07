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
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/**
 * Keeps NavBridge's process alive while the phone is in a pocket, which is the normal state during a ride. A
 * foreground service is the Android-supported way to do that: the user no longer has to find NavBridge in Settings
 * and set its battery use to Unrestricted.
 */
class NavBridgeService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private val trialCheck = object : Runnable {
        override fun run() {
            TrialState.check(this@NavBridgeService)
            main.postDelayed(this, 15 * 60_000L)
        }
    }

    override fun onCreate() {
        super.onCreate()
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(CHANNEL, "NavBridge running", NotificationManager.IMPORTANCE_LOW)
            channel.description = "Keeps navigation running with the phone screen off"
            channel.setShowBadge(false)
            nm.createNotificationChannel(channel)
        }
        startForeground(ID, notification())
        main.post(trialCheck)
    }

    override fun onDestroy() {
        main.removeCallbacks(trialCheck)
        super.onDestroy()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    override fun onBind(intent: Intent?): IBinder? = null

    private fun notification() = NotificationCompat.Builder(this, CHANNEL)
        .setSmallIcon(R.drawable.ic_stat_nav)
        .setContentTitle("NavBridge is ready")
        .setContentText("Keeps navigation running with the phone screen off.")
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

        fun start(context: Context) {
            try {
                ContextCompat.startForegroundService(context, Intent(context, NavBridgeService::class.java))
            } catch (e: Exception) {
                DebugLog.log("Couldn't start the foreground service: $e")
            }
        }
    }
}
