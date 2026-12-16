package com.cubevg.navmap.core

import com.cubevg.navmap.core.Prop.alnum
import com.cubevg.navmap.core.Prop.chance
import com.cubevg.navmap.core.Prop.pick
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 8c1d0c9: a reinstalled NavMap makes a new pairing token, and NavBridge, still paired to the old one, refused it for
 * good ("left with only the route line"). Properties, over random tokens and pairing states:
 *  - re-pair: while pairing is open, a NavMap whose hello carried its token's fingerprint replaces the paired one;
 *  - and the fix keeps its guard: without that hello (or with another watch's, or pairing closed) a poll alone never
 *    replaces the paired watch, which keeps working.
 */
class WatchPairingRegressionTest {
    enum class Hello { NEW_WATCH, OTHER_WATCH, PAIRED_WATCH, MALFORMED, NONE }

    data class Case(val paired: String, val newToken: String, val other: String, val hello: Hello, val open: Boolean, val upperCaseHello: Boolean)

    private fun case(r: kotlin.random.Random): Case {
        val paired = r.alnum(16, 64)
        var new = r.alnum(16, 64)
        while (new == paired) new = r.alnum(16, 64)
        return Case(paired, new, r.alnum(16, 64), r.pick(*Hello.values()), r.chance(0.6), r.nextBoolean())
    }

    @Test
    fun aReinstalledNavMapPairsByItselfAndNothingElseDoes() = Prop.forAll("re-pair only with a matching hello", gen = ::case) { c ->
        var now = 5_000_000L
        val saved = mutableListOf<String?>()
        val p = WatchPairing(c.paired, { saved += it }, { now })
        if (c.open) p.openWindow() else {
            p.openWindow()
            now += WatchPairing.WINDOW_MS // opened once, and closed again since
        }
        val fp = when (c.hello) {
            Hello.NEW_WATCH -> WatchPairing.fingerprint(c.newToken)
            Hello.OTHER_WATCH -> WatchPairing.fingerprint(c.other)
            Hello.PAIRED_WATCH -> WatchPairing.fingerprint(c.paired)
            Hello.MALFORMED -> WatchPairing.fingerprint(c.newToken).take(20)
            Hello.NONE -> null
        }?.let { if (c.upperCaseHello) it.uppercase() else it }
        if (fp != null) {
            // offer() says whether the hello came from a NavMap other than the paired one.
            val notPaired = p.offer(fp)
            assertEquals("offer($fp)", c.hello == Hello.NEW_WATCH || c.hello == Hello.OTHER_WATCH, notPaired)
        }

        val shouldRepair = c.open && c.hello == Hello.NEW_WATCH
        assertEquals("accepts the new NavMap's polls", shouldRepair, p.accepts(c.newToken))
        if (shouldRepair) {
            assertEquals(listOf<String?>(c.newToken), saved)
            assertTrue(p.accepts(c.newToken))
            assertFalse("the old token still answered", p.accepts(c.paired))
        } else {
            assertTrue("nothing saved: $saved", saved.isEmpty())
            assertTrue("the paired watch was dropped", p.accepts(c.paired))
            // The NavMap that did say hello is the one that may take over.
            assertEquals("accepts the NavMap that said hello", c.open && c.hello == Hello.OTHER_WATCH, p.accepts(c.other))
        }
    }
}
