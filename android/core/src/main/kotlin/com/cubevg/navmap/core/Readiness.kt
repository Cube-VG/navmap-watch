package com.cubevg.navmap.core

/**
 * The one answer the Ride screen gives: can the rider ride, and if not, the single thing to fix first. Everything
 * NavBridge knows goes in as [Checks]; the first failing check in the order a rider would fix them comes out.
 * Warnings (notifications off, no map key, a refused key) are not here: turns reach the watch without them.
 */
sealed interface Readiness {
    /** A route is running: the screen mirrors the watch. */
    data object Riding : Readiness

    data object Ready : Readiness

    /** Not known yet, a few seconds after NavBridge starts. Shown as neither a fault nor a go. */
    data object Checking : Readiness

    data class Fix(val what: Blocker) : Readiness

    enum class Blocker {
        TERMS,
        ACCESS_OFF,
        /** Granted in Settings, but Android hasn't connected the listener: turns don't arrive. */
        ACCESS_STUCK,
        GARMIN_MISSING,
        GARMIN_NOT_ANSWERING,
        GARMIN_UPDATE,
        NO_WATCH,
        WATCH_AWAY,
        NAVMAP_MISSING,
        NAVMAP_NOT_PAIRED,
    }

    enum class Access { OFF, STARTING, ON, STUCK }

    enum class Garmin { CHECKING, READY, MISSING, NOT_ANSWERING, NEEDS_UPDATE }

    /**
     * [navMapHeard]: NavMap asked for turns a moment ago, which proves Garmin Connect, the watch and NavMap all
     * work, whatever Garmin's own status says (it is wrong at times: Garmin bug CIQQA-4631).
     * [navMapInstalled] is null until Garmin Connect has answered the question.
     */
    data class Checks(
        val riding: Boolean,
        val agreed: Boolean,
        val access: Access,
        val garmin: Garmin,
        val watchesKnown: Int,
        val watchConnected: Boolean,
        val navMapInstalled: Boolean?,
        val navMapRefused: Boolean,
        val navMapHeard: Boolean,
    )

    companion object {
        /** How long after it starts NavBridge waits for Android to connect the listener before calling it stuck. */
        const val ACCESS_SETTLE_MS = 10_000L

        fun access(granted: Boolean, connected: Boolean, sinceStartMs: Long): Access = when {
            !granted -> Access.OFF
            connected -> Access.ON
            sinceStartMs < ACCESS_SETTLE_MS -> Access.STARTING
            else -> Access.STUCK
        }

        fun of(c: Checks): Readiness {
            if (c.riding) return Riding
            if (!c.agreed) return Fix(Blocker.TERMS)
            when (c.access) {
                Access.OFF -> return Fix(Blocker.ACCESS_OFF)
                Access.STUCK -> return Fix(Blocker.ACCESS_STUCK)
                Access.STARTING -> return Checking
                Access.ON -> Unit
            }
            // A NavMap paired with another phone's NavBridge is heard from too, so this comes before navMapHeard.
            if (c.navMapRefused) return Fix(Blocker.NAVMAP_NOT_PAIRED)
            if (c.navMapHeard) return Ready
            when (c.garmin) {
                Garmin.CHECKING -> return Checking
                Garmin.MISSING -> return Fix(Blocker.GARMIN_MISSING)
                Garmin.NOT_ANSWERING -> return Fix(Blocker.GARMIN_NOT_ANSWERING)
                Garmin.NEEDS_UPDATE -> return Fix(Blocker.GARMIN_UPDATE)
                Garmin.READY -> Unit
            }
            if (c.watchesKnown == 0) return Fix(Blocker.NO_WATCH)
            if (!c.watchConnected) return Fix(Blocker.WATCH_AWAY)
            return when (c.navMapInstalled) {
                false -> Fix(Blocker.NAVMAP_MISSING)
                null -> Checking
                true -> Ready
            }
        }
    }
}
