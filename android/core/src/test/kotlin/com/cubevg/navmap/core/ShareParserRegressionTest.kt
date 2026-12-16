package com.cubevg.navmap.core

import com.cubevg.navmap.core.Prop.chance
import com.cubevg.navmap.core.Prop.letters
import com.cubevg.navmap.core.Prop.pick
import org.junit.Assert.assertEquals
import org.junit.Test
import java.net.URLEncoder
import java.util.Locale

/**
 * 8c1d0c9: a route shared from Google Maps comes with the label "Shared route", and the destination was named that
 * instead of the place the link goes to. Property: for any /maps/dir/ link, the destination is named after its last
 * stop when that stop is a name, and keeps the share's name when the last stop is only coordinates; its position is
 * the link's last route pin, or the stop itself.
 */
class ShareParserRegressionTest {
    data class Link(val url: String, val shareName: String?, val lastStopName: String?, val lastStop: String, val pin: LatLng?)

    /** As Google writes them: plain decimals, never 1.0E-4. */
    private fun coord(r: kotlin.random.Random, max: Double) = String.format(Locale.ROOT, "%.6f", r.nextDouble(-max, max))

    private fun stop(r: kotlin.random.Random): Pair<String, String?> =
        if (r.chance(0.35)) "${coord(r, 80.0)},${coord(r, 179.0)}" to null
        else List(r.nextInt(1, 5)) { r.letters(2, 10) }.joinToString(" ").let { it to it }

    private fun link(r: kotlin.random.Random): Link {
        val stops = List(r.nextInt(1, 4)) { stop(r) }
        val (last, lastName) = stops.last()
        val pinText = if (r.chance(0.6)) coord(r, 80.0) to coord(r, 179.0) else null
        val sb = StringBuilder(r.pick("https://www.google.com/maps/dir/", "https://google.com/maps/dir/", "https://maps.google.co.in/maps/dir/"))
        for ((text, _) in stops) sb.append(URLEncoder.encode(text, "UTF-8")).append('/')
        if (r.nextBoolean()) sb.append("@${coord(r, 80.0)},${coord(r, 179.0)},${r.nextInt(3, 21)}z/")
        if (pinText != null || r.nextBoolean()) {
            sb.append("data=!4m${r.nextInt(2, 20)}!4m${r.nextInt(2, 20)}!1m1!4e1")
            // Google writes a pin per stop it knows; the last one is the destination.
            if (pinText != null) {
                if (r.nextBoolean()) sb.append("!1m5!1m1!1s0x0:0x${r.nextInt(1, Int.MAX_VALUE).toString(16)}!2m2!1d${coord(r, 179.0)}!2d${coord(r, 80.0)}")
                sb.append("!1m5!1m1!1s0x0:0x${r.nextInt(1, Int.MAX_VALUE).toString(16)}!2m2!1d${pinText.second}!2d${pinText.first}")
            }
            if (r.nextBoolean()) sb.append("?entry=ttu")
        }
        val shareName = r.pick("Shared route", "Route", null, r.letters(3, 12))
        val pin = pinText?.let { LatLng(it.first.toDouble(), it.second.toDouble()) }
        return Link(sb.toString(), shareName, lastName, last, pin)
    }

    @Test
    fun aSharedRouteIsNamedAfterWhereItGoes() = Prop.forAll("directions link named after its last stop", gen = ::link) { l ->
        val d = ShareParser.destination(l.url, l.shareName)
        val expectedName = l.lastStopName ?: l.shareName
        when {
            l.pin != null -> assertEquals(Destination.Point(l.pin.lat, l.pin.lng, expectedName), d)
            l.lastStopName == null -> {
                val (lat, lng) = l.lastStop.split(',').map(String::toDouble)
                assertEquals(Destination.Point(lat, lng, expectedName), d)
            }
            else -> assertEquals(Destination.Address(l.lastStop, expectedName), d)
        }
    }
}
