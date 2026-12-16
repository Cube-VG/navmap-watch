package com.cubevg.navmap.core

import org.junit.Assume.assumeTrue
import org.junit.Test
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

/**
 * Timings of the phone's per-route and per-poll work, on routes as long as the ones riders take. Off by default:
 * NAVMAP_BENCH=1 ./gradlew :core:test --tests '*SpeedBench*' -i
 */
class SpeedBench {
    private fun route(km: Double, stepM: Double, seed: Int): List<LatLng> {
        val r = Random(seed)
        var lat = 28.6
        var lng = 77.2
        var heading = 0.0
        val out = ArrayList<LatLng>()
        repeat((km * 1000 / stepM).toInt()) {
            heading += (r.nextDouble() - 0.5) * 0.6
            lat += cos(heading) * stepM / 110_574.0
            lng += sin(heading) * stepM / (111_320.0 * cos(Math.toRadians(lat)))
            out += LatLng((lat * 1e5).toInt() / 1e5, (lng * 1e5).toInt() / 1e5)
        }
        return out
    }

    private inline fun time(label: String, reps: Int, block: () -> Any?) {
        repeat(maxOf(1, reps / 5)) { block() } // warm-up
        val t0 = System.nanoTime()
        var sink = 0
        repeat(reps) { sink += block().hashCode() }
        val us = (System.nanoTime() - t0) / 1000.0 / reps
        println("BENCH %-44s %12.1f µs  (%d)".format(label, us, sink and 1))
    }

    @Test
    fun timings() {
        assumeTrue(System.getenv("NAVMAP_BENCH") != null)
        val long = route(300.0, 20.0, 1)        // 15,000 points: a long trip
        val stretch = WatchStretch(long).line() // what sendStretch() thins
        println("BENCH route ${long.size} points, stretch ${stretch.size}")
        time("Polyline.forWatch(stretch)", 50) { Polyline.forWatch(stretch) }
        time("NavCodec.routeForWatch(stretch)", 50) { NavCodec.routeForWatch(stretch) }
        time("Polyline.forWatch(whole route)", 5) { Polyline.forWatch(long) }
        time("NavCodec.routeForWatch(whole route)", 5) { NavCodec.routeForWatch(long) }
        time("WatchStretch(whole route)", 20) { WatchStretch(long) }
        val p = long[long.size / 2]
        time("Polyline.distanceTo(whole route)", 200) { Polyline.distanceTo(long, p) }
        val s = WatchStretch(long)
        var k = 0
        time("WatchStretch.moveTo along the ride", 2000) { k = (k + 7) % long.size; s.moveTo(long[k]) }
        val icon = IntArray(144 * 144) { i -> if ((i % 144) in 60..84) 0xff000000.toInt() else 0 }
        time("ArrowEncoder.encode(144x144)", 200) { ArrowEncoder.encode(icon, 144, 144) }
        val bits = ArrowEncoder.encode(icon, 144, 144)!!
        time("NavCodec.arrow", 2000) { NavCodec.arrow(bits) }
    }
}
