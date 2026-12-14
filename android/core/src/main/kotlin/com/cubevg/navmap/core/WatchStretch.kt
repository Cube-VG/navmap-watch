package com.cubevg.navmap.core

/**
 * The part of a route line NavMap is sent. The watch shows a few kilometres around the rider (zoom 14 to 16) and
 * redraws every point each second, so it gets the next [AHEAD_M] in full detail instead of the whole route thinned
 * to [Polyline.MAX_WATCH_POINTS]: on a 300 km route that put the line up to 128 m off the road. Once the rider is
 * halfway through, the stretch starts again from where they are.
 */
class WatchStretch(private val points: List<LatLng>) {
    /** Metres along the route to each point. */
    private val along = DoubleArray(points.size)

    /** The route point the stretch starts at. */
    var start = 0
        private set

    init {
        for (i in 1 until points.size) along[i] = along[i - 1] + Polyline.metres(points[i - 1], points[i])
    }

    /** From [start] to the first point [AHEAD_M] or more along, or the end of the route. */
    fun line(): List<LatLng> = points.subList(start, end() + 1)

    /**
     * The rider is at [at]. True when that is halfway through the stretch or past it, and the stretch now starts
     * there. A rider further than [ON_LINE_M] from the route doesn't move it: they are off route, and get a new one.
     */
    fun moveTo(at: LatLng): Boolean {
        if (points.size < 2) return false
        val end = end()
        // This stretch first, so a road the route comes back to further on isn't taken for where the rider is.
        var (i, off) = Polyline.nearest(points, at, start, end)
        if (off > ON_LINE_M && end < points.size - 1) {
            val rest = Polyline.nearest(points, at, end, points.size - 1)
            i = rest.first
            off = rest.second
        }
        if (off > ON_LINE_M || along[i] - along[start] < AHEAD_M / 2) return false
        start = i
        return true
    }

    private fun end(): Int {
        var end = start
        while (end < points.size - 1 && along[end] - along[start] < AHEAD_M) end++
        return end
    }

    companion object {
        const val AHEAD_M = 15_000.0
        const val ON_LINE_M = 60.0
    }
}
