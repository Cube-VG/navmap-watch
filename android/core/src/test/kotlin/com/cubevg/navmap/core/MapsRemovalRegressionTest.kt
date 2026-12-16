package com.cubevg.navmap.core

import com.cubevg.navmap.core.Prop.chance
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * b6009ca: NavBridge took any removal of Google Maps' card as the end of the navigation, so a card that timed out
 * (5½ minutes standing still) ended a navigation Maps was still running. Property: over any removal reason Android
 * can give, the navigation ends only when Maps itself, or Maps being stopped or blocked, took the card away.
 */
class MapsRemovalRegressionTest {
    // NotificationListenerService.REASON_*: the card went, Maps goes on navigating.
    private val cardOnly = setOf(1, 2, 3, 4, 10, 11, 12, 13, 16, 18, 19, 22, 23)

    // Maps cancelled it, or was stopped, updated, blocked, or its data cleared.
    private val mapsEnded = setOf(5, 6, 7, 8, 9, 14, 15, 17, 20, 21)

    private fun reason(r: kotlin.random.Random): Int = when {
        r.chance(0.7) -> r.nextInt(0, 30)
        r.chance(0.5) -> r.nextInt(-5, 200)
        else -> r.nextInt()
    }

    @Test
    fun onlyMapsStoppingEndsTheNavigation() = Prop.forAll("removal ends navigation only when Maps stopped", gen = ::reason) { reason ->
        val why = MapsRemoval.of(reason)
        assertTrue("no explanation for the log", why.text.isNotBlank())
        when (reason) {
            in cardOnly -> assertFalse("reason $reason ended a navigation Maps still runs", why.mapsStopped)
            in mapsEnded -> assertTrue("reason $reason left a navigation running that Maps ended", why.mapsStopped)
            // Unknown codes end it, as before, and the log names the code.
            else -> assertTrue(why.mapsStopped && why.text.contains(reason.toString()))
        }
    }
}
