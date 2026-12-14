package com.cubevg.navbridge

import android.app.Application
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.util.concurrent.TimeUnit

/** The ride notification is there for a ride only: a user saw NavBridge "running for 5 hours" doing nothing. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NavBridgeServiceTest {
    @Test
    fun theRideNotificationGoesByItselfAfterTheRide() {
        val service = Robolectric.buildService(NavBridgeService::class.java).create().get()
        val shadow = shadowOf(service)
        assertNotNull(shadow.lastForegroundNotification)
        ShadowLooper.idleMainLooper(NavBridgeService.IDLE_STOP_MS - 60_000L, TimeUnit.MILLISECONDS)
        assertFalse("stopped before the quiet minutes were up", shadow.isStoppedBySelf)
        ShadowLooper.idleMainLooper(2, TimeUnit.MINUTES)
        assertTrue("still running with no ride", shadow.isStoppedBySelf)
    }
}
