package com.cubevg.navmap.core

import com.cubevg.navmap.core.Readiness.Access
import com.cubevg.navmap.core.Readiness.Blocker
import com.cubevg.navmap.core.Readiness.Checks
import com.cubevg.navmap.core.Readiness.Fix
import com.cubevg.navmap.core.Readiness.Garmin
import org.junit.Assert.assertEquals
import org.junit.Test

class ReadinessTest {
    /** Everything fine, nothing running. */
    private val fine = Checks(
        riding = false,
        agreed = true,
        access = Access.ON,
        garmin = Garmin.READY,
        watchesKnown = 1,
        watchConnected = true,
        navMapInstalled = true,
        navMapRefused = false,
        navMapHeard = false,
    )

    @Test
    fun readyOnlyWhenEveryCheckPasses() {
        assertEquals(Readiness.Ready, Readiness.of(fine))
    }

    /** The old screen said "Ready to ride" from three phone settings alone. */
    @Test
    fun phoneSettingsAloneAreNotReady() {
        assertEquals(Fix(Blocker.GARMIN_MISSING), Readiness.of(fine.copy(garmin = Garmin.MISSING, watchesKnown = 0, watchConnected = false, navMapInstalled = null)))
        assertEquals(Fix(Blocker.NO_WATCH), Readiness.of(fine.copy(watchesKnown = 0, watchConnected = false, navMapInstalled = null)))
        assertEquals(Fix(Blocker.NAVMAP_MISSING), Readiness.of(fine.copy(navMapInstalled = false)))
    }

    @Test
    fun eachBlockerIsNamed() {
        assertEquals(Fix(Blocker.TERMS), Readiness.of(fine.copy(agreed = false)))
        assertEquals(Fix(Blocker.ACCESS_OFF), Readiness.of(fine.copy(access = Access.OFF)))
        assertEquals(Fix(Blocker.ACCESS_STUCK), Readiness.of(fine.copy(access = Access.STUCK)))
        assertEquals(Fix(Blocker.GARMIN_NOT_ANSWERING), Readiness.of(fine.copy(garmin = Garmin.NOT_ANSWERING)))
        assertEquals(Fix(Blocker.GARMIN_UPDATE), Readiness.of(fine.copy(garmin = Garmin.NEEDS_UPDATE)))
        assertEquals(Fix(Blocker.WATCH_AWAY), Readiness.of(fine.copy(watchConnected = false)))
        assertEquals(Fix(Blocker.NAVMAP_NOT_PAIRED), Readiness.of(fine.copy(navMapRefused = true)))
    }

    @Test
    fun theFirstThingToFixComesFirst() {
        val nothing = Checks(false, false, Access.OFF, Garmin.MISSING, 0, false, null, false, false)
        assertEquals(Fix(Blocker.TERMS), Readiness.of(nothing))
        assertEquals(Fix(Blocker.ACCESS_OFF), Readiness.of(nothing.copy(agreed = true)))
        assertEquals(Fix(Blocker.GARMIN_MISSING), Readiness.of(nothing.copy(agreed = true, access = Access.ON)))
    }

    @Test
    fun notKnownYetIsNeitherAFaultNorAGo() {
        assertEquals(Readiness.Checking, Readiness.of(fine.copy(access = Access.STARTING)))
        assertEquals(Readiness.Checking, Readiness.of(fine.copy(garmin = Garmin.CHECKING)))
        assertEquals(Readiness.Checking, Readiness.of(fine.copy(navMapInstalled = null)))
    }

    /** Garmin's status is wrong at times; a NavMap that just asked for turns settles it. */
    @Test
    fun aNavMapThatAsksForTurnsProvesTheLink() {
        val garminWrong = fine.copy(garmin = Garmin.NOT_ANSWERING, watchConnected = false, navMapInstalled = null, navMapHeard = true)
        assertEquals(Readiness.Ready, Readiness.of(garminWrong))
        // But not the phone's own side of it, and not a NavMap that belongs to another pairing.
        assertEquals(Fix(Blocker.TERMS), Readiness.of(garminWrong.copy(agreed = false)))
        assertEquals(Fix(Blocker.ACCESS_OFF), Readiness.of(garminWrong.copy(access = Access.OFF)))
        assertEquals(Fix(Blocker.NAVMAP_NOT_PAIRED), Readiness.of(garminWrong.copy(navMapRefused = true)))
    }

    @Test
    fun aRunningRouteShowsEvenWithSomethingBroken() {
        assertEquals(Readiness.Riding, Readiness.of(fine.copy(riding = true, watchConnected = false)))
        assertEquals(Readiness.Riding, Readiness.of(fine.copy(riding = true, agreed = false)))
    }

    /** "On" used to come from the Settings list, so on-but-not-working looked fine. */
    @Test
    fun accessIsOnOnlyWhenAndroidHasConnectedIt() {
        assertEquals(Access.OFF, Readiness.access(granted = false, connected = false, sinceStartMs = 60_000))
        assertEquals(Access.ON, Readiness.access(granted = true, connected = true, sinceStartMs = 0))
        assertEquals(Access.STARTING, Readiness.access(granted = true, connected = false, sinceStartMs = 9_999))
        assertEquals(Access.STUCK, Readiness.access(granted = true, connected = false, sinceStartMs = 10_000))
    }
}
