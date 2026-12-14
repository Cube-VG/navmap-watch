package com.cubevg.navbridge

import android.app.Application
import android.os.SystemClock

class NavBridgeApp : Application() {
    override fun onCreate() {
        super.onCreate()
        startedAt = SystemClock.elapsedRealtime()
        LastExit.init(this)
        // No Material You: the lime is the brand, and a wallpaper-derived palette would repaint it.
        Alerts.createChannel(this)
        TrialState.check(this)
        // Garmin Connect's broadcasts only reach a receiver the SDK registers while it runs, and NavMap polls
        // NavServer whenever it's open: both start with the process, which the notification listener keeps alive.
        CiqBridge.init(this)
        NavSession.init(this)
        NavServer.start(this)
    }

    companion object {
        /** When this process started (elapsedRealtime): a few things aren't known for the first seconds. */
        var startedAt = 0L
            private set
    }
}
