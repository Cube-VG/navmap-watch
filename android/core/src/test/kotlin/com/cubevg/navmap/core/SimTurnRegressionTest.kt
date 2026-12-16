package com.cubevg.navmap.core

import com.cubevg.navmap.core.Prop.chance
import com.cubevg.navmap.core.Prop.letters
import com.cubevg.navmap.core.Prop.pick
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * 7626597 (with the watch side in 8e4849d): a demo ride started the watch's seven-day trial, because its turns looked
 * like real ones. Property: on every path a turn reaches the watch (Connect IQ "nav", the plain poll reply, the
 * compact poll reply), a demo turn carries "sim":1, a real one never does, and nothing else differs.
 */
class SimTurnRegressionTest {
    data class Turn(val info: NavInfo, val arrow: List<Int>?, val arrowHash: Int, val routeVersion: Int, val pollQuery: String, val seq: Int, val sendArrow: Boolean)

    private fun turn(r: kotlin.random.Random): Turn {
        val words = List(r.nextInt(1, 6)) { r.letters(1, 9) }.joinToString(" ")
        val metres = r.nextInt(0, 50_000)
        val info = NavInfo(
            kind = r.pick(*NavKind.values()),
            instruction = r.pick("Turn left onto ", "Turn right onto ", "Continue on ", "") + words,
            distance = if (r.chance(0.8)) Distance(if (metres >= 1000) "${metres / 1000} km" else "$metres m", metres) else null,
            trip = r.pick("Arrive ", "") + "${r.nextInt(0, 24)}:${r.nextInt(10, 60)}",
            eta = if (r.nextBoolean()) "${r.nextInt(0, 24)}:${r.nextInt(10, 60)}" else null,
        )
        val arrow = if (r.chance(0.7)) List(ArrowEncoder.SIZE * 2) { r.nextInt() } else null
        val ah = r.nextInt()
        val rv = r.nextInt(1, 1 shl 30)
        // The watch already has this arrow and line, or older ones.
        val query = "k=${r.letters(32, 32)}&ah=${if (r.nextBoolean()) ah else r.nextInt()}&rv=${if (r.nextBoolean()) rv else r.nextInt()}" +
            if (r.nextBoolean()) "&c=1" else ""
        return Turn(info, arrow, ah, rv, query, r.nextInt(1, 100_000), r.nextBoolean())
    }

    @Test
    fun demoTurnsAreMarkedOnEveryPathAndRealOnesNever() = Prop.forAll("sim:1 iff demo, on every path", gen = ::turn) { t ->
        val arrow = t.arrow?.toIntArray()
        val poll = WatchProtocol.poll(t.pollQuery)
        val route = listOf(1_300_000, 7_700_000, 1_300_100, 7_700_050)
        val paths = mapOf<String, (Boolean) -> Map<String, Any>>(
            "nav message" to { sim -> WatchProtocol.nav(t.seq, t.info, arrow, t.arrowHash, t.sendArrow, simulated = sim) },
            "poll reply" to { sim -> WatchProtocol.navReply(t.info, arrow, t.arrowHash, route, t.routeVersion, poll, simulated = sim) },
            "compact poll reply" to { sim -> WatchProtocol.compactNavReply(t.info, arrow, t.arrowHash, "_p~iF~ps|U", t.routeVersion, poll, simulated = sim) },
        )
        for ((path, send) in paths) {
            val real = send(false)
            val demo = send(true)
            assertEquals("$path: a real turn is marked", null, real["sim"])
            assertEquals("$path: a demo turn is not marked", 1, demo["sim"])
            assertEquals("$path: the mark changes something else", real, demo - "sim")
        }
    }
}
