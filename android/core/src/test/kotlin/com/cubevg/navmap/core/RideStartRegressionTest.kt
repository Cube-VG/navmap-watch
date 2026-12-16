package com.cubevg.navmap.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

/**
 * "Open NavMap?" on the watch closes a NavMap that is already open, so NavBridge may only ask when NavMap is known
 * to be shut.
 *  - 8c1d0c9: it asked while NavMap was being heard from (polls refused, or Connect IQ messages).
 *  - 8201853: it asked at once after Android restarted NavBridge mid-ride, before a poll could arrive.
 * The input space is four flags (16 combinations); 300 random draws cover each many times.
 */
class RideStartRegressionTest {
    data class Seen(val polling: Boolean, val heard: Boolean, val appOpen: Boolean, val justStarted: Boolean)

    private fun seen(r: kotlin.random.Random) = Seen(r.nextBoolean(), r.nextBoolean(), r.nextBoolean(), r.nextBoolean())

    private fun Seen.decide() = RideStart.of(polling, heard, appOpen, justStarted)

    @Test
    fun noPromptWhileNavMapIsHeardFrom() = Prop.forAll("heard => no prompt", gen = ::seen) { s ->
        if (s.heard || s.polling) assertNotEquals(RideStart.ASK, s.decide())
    }

    @Test
    fun noPromptRightAfterNavBridgeRestarts() = Prop.forAll("just started => no prompt", gen = ::seen) { s ->
        if (s.justStarted) assertNotEquals(RideStart.ASK, s.decide())
    }

    @Test
    fun aShutNavMapIsStillAskedFor() = Prop.forAll("nothing heard, not just started => prompt", gen = ::seen) { s ->
        if (!s.polling && !s.heard && !s.justStarted) assertEquals(RideStart.ASK, s.decide())
    }
}
