package com.cubevg.navmap.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RideDecisionsTest {
    @Test
    fun aShutNavMapIsAskedToOpen() {
        assertEquals(RideStart.ASK, RideStart.of(polling = false, heard = false, appOpen = false, justStarted = false))
    }

    @Test
    fun anOpenNavMapIsNeverAskedToOpenBecauseThePromptClosesIt() {
        for (appOpen in listOf(true, false)) for (justStarted in listOf(true, false)) {
            assertEquals(RideStart.FETCHING, RideStart.of(polling = true, heard = true, appOpen, justStarted))
            assertTrue(RideStart.of(polling = false, heard = true, appOpen, justStarted) != RideStart.ASK)
        }
        assertEquals(RideStart.SEND, RideStart.of(polling = false, heard = true, appOpen = true, justStarted = false))
    }

    @Test
    fun refusedPollsMeanPairAgainNotOpen() {
        assertEquals(RideStart.NOT_PAIRED, RideStart.of(polling = false, heard = true, appOpen = false, justStarted = false))
    }

    /** The field fault: NavBridge was restarted in mid-ride, asked at once, and the prompt closed an open NavMap. */
    @Test
    fun aNavBridgeThatJustRestartedWaitsForAPollBeforeAsking() {
        assertEquals(RideStart.WAIT, RideStart.of(polling = false, heard = false, appOpen = false, justStarted = true))
        // Connect IQ's "open" alone is not trusted: it is stale after a restart.
        assertEquals(RideStart.WAIT, RideStart.of(polling = false, heard = false, appOpen = true, justStarted = true))
    }

    @Test
    fun onTheLineNeverAsksForANewOne() {
        val off = OffRoute()
        for (t in 0L..120_000L step 5_000L) assertFalse(off.check(offM = 60.0, now = t, lastLineAt = 0))
    }

    @Test
    fun offTheLineAsksOnlyAfterEightSecondsAndThirtySinceTheLastLine() {
        val off = OffRoute()
        assertFalse(off.check(200.0, now = 100_000, lastLineAt = 0))
        assertFalse(off.check(200.0, now = 107_999, lastLineAt = 0))
        assertTrue(off.check(200.0, now = 108_000, lastLineAt = 0))

        val soon = OffRoute()
        assertFalse(soon.check(200.0, now = 10_000, lastLineAt = 0))
        assertFalse(soon.check(200.0, now = 29_999, lastLineAt = 0))
        assertTrue(soon.check(200.0, now = 30_000, lastLineAt = 0))
    }

    @Test
    fun aGlanceOffTheLineIsForgotten() {
        val off = OffRoute()
        assertFalse(off.check(200.0, now = 100_000, lastLineAt = 0))
        assertFalse(off.check(10.0, now = 104_000, lastLineAt = 0))
        assertFalse(off.check(200.0, now = 109_000, lastLineAt = 0))
        assertTrue(off.check(200.0, now = 117_000, lastLineAt = 0))
    }

    @Test
    fun aRiderWhoStaysOffIsAskedForLessAndLessOften() {
        val off = OffRoute()
        var lastLineAt = 0L
        val asked = mutableListOf<Long>()
        for (t in 0L..900_000L step 1_000L) {
            if (off.check(200.0, t, lastLineAt)) {
                asked += t - lastLineAt
                lastLineAt = t
                off.newLine()
            }
        }
        assertEquals(listOf(30_000L, 60_000L, 120_000L, 240_000L, 240_000L), asked.take(5))
    }

    @Test
    fun gettingBackOnTheLineOrANewTripResetsTheWait() {
        val off = OffRoute()
        assertFalse(off.check(200.0, 0, 0))
        assertTrue(off.check(200.0, 30_000, 0))
        off.newLine()
        assertFalse(off.check(10.0, 31_000, 30_000))
        assertFalse(off.check(200.0, 52_000, 30_000))
        assertTrue(off.check(200.0, 60_000, 30_000)) // 30 s, not 60

        assertFalse(off.check(200.0, 61_000, 60_000))
        off.newTrip()
        assertFalse(off.check(200.0, 80_000, 60_000))
        assertTrue(off.check(200.0, 90_000, 60_000))
    }
}
