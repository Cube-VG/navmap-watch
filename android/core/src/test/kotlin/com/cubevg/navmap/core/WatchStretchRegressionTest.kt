package com.cubevg.navmap.core

import com.cubevg.navmap.core.Prop.chance
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.cos
import kotlin.math.sin

/**
 * 0da8607: the whole route was thinned to 250 points for the watch, so on a long trip the blue line ran far off the
 * road (128 m on a 300 km route). Property: on any long winding road, wherever the rider has got to, the line the
 * watch is sent (both the compact and the plain form) stays within 5 m of the road for the 5 km ahead of the rider.
 */
class WatchStretchRegressionTest {
    /** A winding road heading north from (lat, lng): east offset amp·sin(north / bend + phase). */
    data class Road(val lat: Double, val lng: Double, val km: Int, val stepM: Int, val amp: Double, val bend: Double, val phase: Double, val riderKm: List<Double>, val gpsNoiseM: Double) {
        private val kx = 111_320.0 * cos(Math.toRadians(lat))

        fun at(north: Double, east: Double = 0.0) =
            LatLng(lat + north / 110_574.0, lng + (amp * sin(north / bend + phase) + east) / kx)

        fun points(): List<LatLng> = (0..km * 1000 / stepM).map { at(it * stepM.toDouble()) }
    }

    private fun road(r: kotlin.random.Random): Road {
        val km = r.nextInt(40, 251)
        // The rider moves on in random hops; a hop past the stretch's end is a gap in the watch's positions.
        val rider = generateSequence(0.0) { it + r.nextDouble(0.3, 25.0) }.takeWhile { it < km - 5 }.toList()
        return Road(
            lat = r.nextDouble(-60.0, 60.0),
            lng = r.nextDouble(-170.0, 170.0),
            km = km,
            stepM = r.nextInt(10, 41),
            amp = r.nextDouble(40.0, 200.0),
            bend = r.nextDouble(300.0, 900.0),
            phase = r.nextDouble(0.0, 6.28),
            riderKm = rider,
            gpsNoiseM = if (r.chance(0.5)) r.nextDouble(0.0, 20.0) else 0.0,
        )
    }

    @Test
    fun theWatchLineStaysOnTheRoadAheadOfTheRider() = Prop.forAll("watch line within 5 m of the road ahead", 200, ::road) { road ->
        val route = road.points()
        val stretch = WatchStretch(route)
        for (km in road.riderKm) {
            val north = km * 1000.0
            stretch.moveTo(road.at(north, east = road.gpsNoiseM))
            // What NavSession sends: NavCodec's compact line (NavMap 0.6+) and Polyline.forWatch's plain one.
            val compact = Polyline.decode(NavCodec.routeForWatch(stretch.line()))
            val plain = Polyline.forWatch(stretch.line()).chunked(2) { LatLng(it[0] / 1e5, it[1] / 1e5) }
            // The line starts at the rider's nearest segment; with GPS noise that can be a point past the one behind.
            val from = ((north + 30) / road.stepM).toInt() + 1
            val ahead = route.subList(from, minOf(route.size, from + 5_000 / road.stepM + 1))
            for ((form, line) in listOf("compact" to compact, "plain" to plain)) {
                assertTrue("$form: ${line.size} points", line.size <= Polyline.MAX_WATCH_POINTS)
                val worst = ahead.maxOf { Polyline.distanceTo(line, it) }
                assertTrue("$form line ${"%.1f".format(worst)} m off the road ahead of a rider at $km km", worst < 5.0)
            }
        }
    }
}
