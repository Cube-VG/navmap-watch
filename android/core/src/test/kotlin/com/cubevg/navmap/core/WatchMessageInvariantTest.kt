package com.cubevg.navmap.core

import com.cubevg.navmap.core.Prop.chance
import com.cubevg.navmap.core.Prop.letters
import kotlin.math.roundToInt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Rules the watch relies on but the phone never checked: what goes out in /nav can always be read back exactly, and
 * never outgrows what the watch draws.
 */
class WatchMessageInvariantTest {
    private fun route(r: kotlin.random.Random): List<LatLng> {
        var lat = r.nextDouble(-60.0, 60.0)
        var lng = r.nextDouble(-179.0, 179.0)
        return List(r.nextInt(0, 2_000)) {
            lat += r.nextDouble(-0.002, 0.002)
            lng += r.nextDouble(-0.002, 0.002)
            LatLng(lat, lng)
        }
    }

    @Test
    fun `route line never exceeds the watch limit, and keeps both ends`() =
        Prop.forAll("routeForWatch", gen = { r -> route(r) to r.nextInt(2, 400) }) { (points, max) ->
            val sent = Polyline.decode(NavCodec.routeForWatch(points, max))
            assertTrue("${sent.size} points for a limit of $max", sent.size <= max)
            if (points.isNotEmpty()) {
                val q = { p: LatLng -> (p.lat * 1e5).roundToInt() to (p.lng * 1e5).roundToInt() }
                assertEquals("start moved", q(points.first()), q(sent.first()))
                assertEquals("end moved", q(points.last()), q(sent.last()))
            }
        }

    @Test
    fun `turn line splits back into its six fields`() =
        Prop.forAll("navLine", gen = { r ->
            fun text() = r.letters(0, 12).let { if (r.chance(0.4)) "$it|x" else it }
            listOf(r.nextInt(-1, 100_000), r.nextInt(0, 360), r.nextInt(0, 9)) to listOf(text(), text(), text())
        }) { (n, s) ->
            val parts = NavCodec.navLine(n[0], n[1], n[2], s[0], s[1], s[2]).split('|', limit = 6)
            assertEquals(listOf(n[0], n[1], n[2]).map(Int::toString), parts.take(3))
            assertEquals(s[0].replace('|', '/'), parts[3])
            assertEquals(s[1].replace('|', '/'), parts[4])
            assertEquals("instruction must survive whole", s[2], parts[5])
        }

    @Test
    fun `arrow text uses only safe characters and decodes to the same pixels`() =
        Prop.forAll("arrow", gen = { r -> IntArray(ArrowEncoder.SIZE * 2) { if (r.chance(0.3)) 0 else r.nextInt() and if (it % 2 == 1) 0xFFFF else -1 } }) { bits ->
            val text = NavCodec.arrow(bits)
            assertTrue("unsafe character in \"$text\"", text.all { it in '?'..'~' })
            assertTrue("pixels changed", decodeArrow(text).contentEquals(bits))
        }

    /** The watch's reading of [NavCodec.arrow]. */
    private fun decodeArrow(text: String): IntArray {
        val out = IntArray(ArrowEncoder.SIZE * 2)
        var i = 0
        var row = 0
        fun next() = text[i++].code - 63
        while (i < text.length) {
            val rows = next()
            val runs = List(next()) { next() to next() }
            repeat(rows) {
                for ((x0, x1) in runs) for (x in x0 until x1) {
                    if (x < 32) out[row * 2] = out[row * 2] or (1 shl (31 - x))
                    else out[row * 2 + 1] = out[row * 2 + 1] or (1 shl (47 - x))
                }
                row++
            }
        }
        return out
    }
}
