package com.cubevg.navmap.core

/**
 * What NavBridge does about NavMap when Google Maps starts navigating. The watch shows "Open NavMap?" even over a
 * NavMap that is open, and closes it, so the watch is asked only when NavMap is known to be shut.
 */
enum class RideStart {
    /** NavMap is polling: it fetches the turns itself. */
    FETCHING,

    /** NavMap is open and talks over Connect IQ: send it the turns. */
    SEND,

    /** NavMap is open, but its polls are refused: it has to be paired again. */
    NOT_PAIRED,

    /** NavBridge has only just started and doesn't know yet: wait for a poll before asking. */
    WAIT,

    /** NavMap is shut: ask the watch to open it. */
    ASK;

    companion object {
        /**
         * @param polling NavMap's polls are being answered
         * @param heard NavMap was heard from in the last seconds, by a poll, refused or not, or a message
         * @param appOpen Connect IQ says NavMap is open
         * @param justStarted NavBridge itself started seconds ago (Android may have restarted it in mid-ride)
         */
        fun of(polling: Boolean, heard: Boolean, appOpen: Boolean, justStarted: Boolean): RideStart = when {
            polling -> FETCHING
            heard && appOpen -> SEND
            heard -> NOT_PAIRED
            justStarted -> WAIT
            else -> ASK
        }
    }
}

/**
 * Decides when the watch has left the blue route line for long enough to ask Google for a new one. A rider who
 * keeps off the line (a road Google doesn't know) is asked for less and less often: the wait doubles per new line
 * they still aren't on, up to eight times.
 */
class OffRoute(
    private val farM: Double = 60.0,
    private val forMs: Long = 8_000L,
    private val gapMs: Long = 30_000L,
) {
    private var since: Long? = null
    private var tries = 0

    /** A new destination: the rider starts with a clean slate. */
    fun newTrip() {
        since = null
        tries = 0
    }

    /** A new line arrived: time off the old one doesn't count against it. */
    fun newLine() {
        since = null
    }

    /**
     * @param offM how far the watch is from the line
     * @param lastLineAt when the current line was fetched, on the same clock as [now]
     * @return true when a new line should be fetched
     */
    fun check(offM: Double, now: Long, lastLineAt: Long): Boolean {
        if (offM <= farM) {
            newTrip()
            return false
        }
        val start = since ?: now.also { since = it }
        if (now - start < forMs || now - lastLineAt < gapMs shl minOf(tries, 3)) return false
        since = null
        tries++
        return true
    }
}
