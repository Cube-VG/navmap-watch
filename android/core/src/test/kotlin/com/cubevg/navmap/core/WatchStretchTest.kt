package com.cubevg.navmap.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.cos
import kotlin.math.sin

class WatchStretchTest {
    private val kx = 111_320.0 * cos(Math.toRadians(12.0))

    /** A point [north] metres up a winding road from 12° N, 77° E, [east] metres off it. */
    private fun at(north: Double, east: Double = 0.0) =
        LatLng(12.0 + north / 110_574.0, 77.0 + (150.0 * sin(north / 400.0) + east) / kx)

    /** A winding road, a point every 20 m. */
    private fun road(km: Int) = (0..km * 50).map { at(it * 20.0) }

    @Test
    fun theWatchLineStaysOnTheRoadOnALongTrip() {
        val route = road(300)
        val line = Polyline.decode(NavCodec.routeForWatch(WatchStretch(route).line()))
        assertTrue("${line.size} points", line.size <= Polyline.MAX_WATCH_POINTS)
        // The watch shows a few kilometres around the rider: there, the line is on the road.
        val worst = route.take(5_000 / 20).maxOf { Polyline.distanceTo(line, it) }
        assertTrue("$worst m off the road", worst < 5.0)
    }

    @Test
    fun theStretchMovesOnHalfwayThrough() {
        val s = WatchStretch(road(300))
        assertEquals(0, s.start)
        assertFalse(s.moveTo(at(3_000.0)))
        assertEquals(0, s.start)
        assertTrue(s.moveTo(at(8_000.0)))
        val line = s.line()
        assertTrue(Polyline.metres(line.first(), at(8_000.0)) <= STEP)
        val length = line.zipWithNext { a, b -> Polyline.metres(a, b) }.sum()
        assertTrue("$length m", length >= WatchStretch.AHEAD_M && length < WatchStretch.AHEAD_M + STEP)
        // The same place again doesn't send it again.
        assertFalse(s.moveTo(at(8_000.0)))
    }

    @Test
    fun offTheRouteTheStretchStays() {
        val s = WatchStretch(road(300))
        assertFalse(s.moveTo(at(8_000.0, east = 200.0)))
        assertEquals(0, s.start)
    }

    @Test
    fun afterAGapTheRiderIsFoundFurtherOn() {
        // No position for a while (the phone slept): the rider is past the end of the stretch.
        val s = WatchStretch(road(300))
        assertTrue(s.moveTo(at(40_000.0)))
        assertTrue(Polyline.metres(s.line().first(), at(40_000.0)) <= STEP)
    }

    @Test
    fun aRoadTheRouteComesBackToLaterIsNotWhereTheRiderIs() {
        // Out 20 km and back along the other side of the road, 10 m west. The rider is 8 m west of the way out.
        val out = road(20)
        val back = out.reversed().map { LatLng(it.lat, it.lng - 10.0 / kx) }
        val s = WatchStretch(out + back)
        assertTrue(s.moveTo(at(8_000.0, east = -8.0)))
        assertEquals(8_000 / 20, s.start, 1)
    }

    @Test
    fun theLastStretchEndsWithTheRoute() {
        val route = road(20)
        val s = WatchStretch(route)
        assertTrue(s.moveTo(at(19_000.0)))
        assertEquals(route.last(), s.line().last())
        assertFalse(WatchStretch(route.take(1)).moveTo(route[0]))
    }

    // The most one point of the winding road is from the next.
    private val STEP = 22.0

    private fun assertEquals(expected: Int, actual: Int, within: Int) =
        assertTrue("$actual, not $expected ± $within", actual in expected - within..expected + within)
}
