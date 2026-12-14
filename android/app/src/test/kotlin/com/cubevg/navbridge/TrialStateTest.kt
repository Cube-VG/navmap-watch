package com.cubevg.navbridge

import android.app.AlarmManager
import android.app.Application
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Trial reminders come from an alarm, since nothing runs in the background between rides any more. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class TrialStateTest {
    @Test
    fun theNextReminderIsArmedForWhenItIsDue() {
        val context = RuntimeEnvironment.getApplication()
        val endsAt = System.currentTimeMillis() / 1000 + 3 * 24 * 3600
        TrialState.update(context, endsAt, 3)
        val alarm = shadowOf(context.getSystemService(AlarmManager::class.java)).peekNextScheduledAlarm()
        assertNotNull("no alarm for the 2-day reminder", alarm)
        assertEquals(endsAt * 1000 - 2 * TrialState.DAY_MS, alarm!!.triggerAtMs)
    }
}
