package com.cubevg.navmap.core

import java.net.URLDecoder
import kotlin.math.roundToInt

/**
 * Messages between NavBridge and the NavMap watch app. Each is a small map with a type in "t".
 * Arrays are sent as lists: the Connect IQ serializer takes List<Int>, not int[].
 *
 * Phone to watch:
 *  - nav:   {"t":"nav","s":seq,"i":instruction,"d":"350 m","dm":350,"e":"Arrive 10:01","ah":hash[,"a":[96 ints]]}
 *           "a" is only sent when the arrow changed; "a":[] with "ah":0 clears it.
 *  - route: {"t":"route","p":[lat·1e5, lng·1e5, …],"rv":version}, an empty list clears the line. NavMap 0.12+ takes
 *           "rv" as the version of the line it has, so a line that arrives after a newer one from a poll is replaced
 *           by the next poll.
 *  - end:   {"t":"end","ar":arrived}, navigation finished; the watch says "Arrived" or "Navigation ended", then closes.
 *  - where: {"t":"where"}, asks for the watch's GPS position.
 *  - idle:  {"t":"idle"}, the answer to a hello when Google Maps isn't navigating.
 *
 * Watch to phone:
 *  - hello: {"t":"hello","v":2[,"la":lat·1e5,"lo":lng·1e5][,"r":1][,"g":1][,"kh":hash]} when NavMap opens, repeated until the
 *           phone answers. "r":1 asks for roads; without it none are sent. NavMap 0.10+ only sends la/lo while it has
 *           the Google Maps key, which it gets once the user has agreed in NavBridge (see the consent reply below).
 *           "g":1 (NavMap 0.12+): the watch says it opened NavMap from the glance list.
 *           "kh" (NavMap 0.13+): a fingerprint of its pairing token (see [WatchPairing.offer]).
 *           "te"/"tr" (NavMap 0.18+): when the trial starts and ends (Unix seconds), and the days left. "tr" -1
 *           means the app is unlocked, 0 means the trial hasn't started yet.
 *  - pos:   {"t":"pos"[,"la","lo"]}, the answer to "where".
 *  - bye:   {"t":"bye"} when NavMap closes. NavMap 0.12+ adds "id" (its run, as in the polls' "s"), "up" (seconds it
 *           ran), "why" when it closed itself ("u" the user chose Exit, "e" the navigation ended; without it the watch
 *           closed NavMap) and "sus":1 when the watch says it is suspending NavMap.
 *
 * NavMap also polls NavBridge over HTTP, which works when Connect IQ messaging doesn't: Garmin Connect runs the
 * watch's makeWebRequest on the phone, and plain HTTP to 127.0.0.1 is allowed.
 *  - GET /nav?k=token&ah=arrowHash&rv=routeVersion[&la=lat·1e5&lo=lng·1e5][&c=1][&kf=keyTail][&s=run][&cr=time]
 *    on 127.0.0.1:18165, with the watch's pairing token (see [WatchPairing]), the hash of the arrow and the version of
 *    the route line the watch has. NavMap 0.18+ adds te/tr (the trial's end and days left) and me (the last map
 *    error code, -1 for none). NavMap 0.10+ adds kf, the last 6 characters of the Google Maps key it has ("none"
 *    for none); any answer then carries "mk", the key itself, while that differs (see [NavEndpoint.withMapsKey]). Any
 *    poll means NavMap is open, except one from a run that has said bye ("s", NavMap 0.12+): it was held up on the way.
 *    NavMap 0.14+ adds cr, when its last run started (Unix seconds), if that run never closed normally: it crashed,
 *    or the watch lost power. Sent until a poll is answered.
 *  - Until the user has agreed in NavBridge to Google's terms and to the use of their location, every poll is
 *    answered {"t":"consent"} (200), before the token is even checked: no pairing, no "mk", and nothing from the
 *    poll is used. NavMap 0.10+ then forgets its key and route line, and says to open NavBridge.
 *  - The reply is always one JSON object (Garmin Connect rejects a top-level array):
 *    {"t":"nav","i","d","dm","e","ah","rv"[,"a":[96 ints]][,"p":[lat·1e5, lng·1e5, …]]} while navigating, with "a"
 *    only when the watch's arrow hash differs and "p" only when its route version does. Route version 0 is no
 *    route; a cleared route gets a new version and "p":[]. Then {"t":"end","ar":arrived} for a minute after
 *    navigation ends, and {"t":"idle"} otherwise.
 *  - With c=1 (NavMap 0.6+) the answer while navigating is compact, see [NavCodec]: {"n":"dm|ah|rv|d|e|i"} with
 *    "A" (arrow runs) instead of "a" and "P" (encoded polyline) instead of "p", under the same rules; "" clears
 *    either. "end" and "idle" don't change.
 *  - A turn from NavBridge's demo ride carries "sim":1, in a poll's reply and in a "nav" message alike. NavMap 0.20+
 *    doesn't start its trial for one: the app promises the trial starts with the first real navigation.
 */
object WatchProtocol {
    const val VERSION = 2
    const val HTTP_PORT = 18165
    const val HTTP_PATH = "/nav"
    const val END_SHOWN_MS = 60_000L

    fun nav(seq: Int, info: NavInfo, arrow: IntArray?, arrowHash: Int, sendArrow: Boolean, simulated: Boolean = false): Map<String, Any> {
        val m = linkedMapOf<String, Any>(
            "t" to "nav",
            "s" to seq,
            "i" to info.instruction,
            "d" to (info.distance?.text ?: ""),
            "dm" to (info.distance?.meters ?: -1),
            "e" to info.trip,
            "ah" to arrowHash,
        )
        if (sendArrow) m["a"] = arrow?.toList() ?: emptyList<Int>()
        if (simulated) m["sim"] = 1
        return m
    }

    fun route(points: List<Int>, version: Int): Map<String, Any> = mapOf("t" to "route", "p" to points, "rv" to version)

    fun end(arrived: Boolean): Map<String, Any> = mapOf("t" to "end", "ar" to arrived)

    fun where(): Map<String, Any> = mapOf("t" to "where")

    fun idle(): Map<String, Any> = mapOf("t" to "idle")

    /** The answer to a poll while navigating: "a" only if the watch's arrow is stale, "p" only if its route line is. */
    fun navReply(info: NavInfo, arrow: IntArray?, arrowHash: Int, route: List<Int>?, routeVersion: Int, poll: Poll, simulated: Boolean = false): Map<String, Any> {
        val m = linkedMapOf<String, Any>(
            "t" to "nav",
            "i" to info.instruction,
            "d" to (info.distance?.text ?: ""),
            "dm" to (info.distance?.meters ?: -1),
            "e" to info.trip,
            "ah" to arrowHash,
            "rv" to routeVersion,
        )
        if (poll.arrowHash != arrowHash) m["a"] = arrow?.toList() ?: emptyList<Int>()
        if (poll.routeVersion != routeVersion) m["p"] = route ?: emptyList<Int>()
        if (simulated) m["sim"] = 1
        return m
    }

    /** [navReply] for NavMap 0.6+, which asks with c=1: the turn as one line, the arrow and route line as text. */
    fun compactNavReply(info: NavInfo, arrow: IntArray?, arrowHash: Int, routeText: String?, routeVersion: Int, poll: Poll, simulated: Boolean = false): Map<String, Any> {
        val line = NavCodec.navLine(info.distance?.meters ?: -1, arrowHash, routeVersion, info.distance?.text ?: "", info.trip, info.instruction)
        val m = linkedMapOf<String, Any>("n" to line)
        if (poll.arrowHash != arrowHash) m["A"] = arrow?.let(NavCodec::arrow) ?: ""
        if (poll.routeVersion != routeVersion) m["P"] = routeText ?: ""
        if (simulated) m["sim"] = 1
        return m
    }

    /** The answer to a poll when Maps isn't navigating: "end" for a minute after navigation ended, then "idle". */
    fun notNavigatingReply(endedAgoMs: Long?, arrived: Boolean): Map<String, Any> =
        if (endedAgoMs != null && endedAgoMs in 0 until END_SHOWN_MS) end(arrived) else idle()

    /** NavMap's GET /nav, read from its query string. Missing or unreadable values are null. */
    data class Poll(
        val key: String?,
        val arrowHash: Int?,
        val routeVersion: Int?,
        val position: LatLng?,
        val compact: Boolean = false,
        val keyTail: String? = null,
        val session: Int? = null,
        val crashedRun: Long? = null,
        val creditW: Int? = null,
        val zoom: Int? = null,
        val trialEndsAt: Long? = null,
        val trialDaysLeft: Int? = null,
        val mapError: Int? = null,
    )

    fun poll(query: String?): Poll {
        val q = query(query)
        return Poll(
            key = q["k"],
            // Read as Long: a hash written unsigned still matches.
            arrowHash = q["ah"]?.toLongOrNull()?.toInt(),
            routeVersion = q["rv"]?.toIntOrNull(),
            position = position(q["la"]?.toDoubleOrNull(), q["lo"]?.toDoubleOrNull()),
            compact = q["c"] == "1",
            keyTail = q["kf"],
            session = q["s"]?.toIntOrNull(),
            crashedRun = q["cr"]?.toLongOrNull(),
            creditW = q["cw"]?.toIntOrNull(),
            zoom = q["z"]?.toIntOrNull(),
            trialEndsAt = q["te"]?.toLongOrNull(),
            trialDaysLeft = q["tr"]?.toIntOrNull(),
            mapError = q["me"]?.toIntOrNull(),
        )
    }

    /** The parameters of a URL query string. A name given twice keeps its first value. */
    fun query(query: String?): Map<String, String> {
        val params = linkedMapOf<String, String>()
        for (part in query.orEmpty().split('&')) {
            if (part.isEmpty()) continue
            val name = decode(part.substringBefore('=')) ?: continue
            val value = decode(part.substringAfter('=', "")) ?: continue
            params.putIfAbsent(name, value)
        }
        return params
    }

    private fun decode(s: String): String? =
        try {
            URLDecoder.decode(s, "UTF-8")
        } catch (e: IllegalArgumentException) {
            null
        }

    sealed class FromWatch {
        data class Hello(
            val version: Int,
            val position: LatLng?,
            val roads: Boolean = false,
            val glance: Boolean = false,
            val token: String? = null,
            val trialEndsAt: Long? = null,
            val trialDaysLeft: Int? = null,
        ) : FromWatch()

        data class Position(val position: LatLng?) : FromWatch()

        /** [why]: "u" the user chose Exit, "e" the navigation ended, null the watch closed NavMap (or it is older than 0.12). */
        data class Bye(val session: Int? = null, val seconds: Int? = null, val why: String? = null, val suspended: Boolean = false) : FromWatch()

        data class Unknown(val raw: Any?) : FromWatch()
    }

    /** Reads one message from the watch. The SDK hands over maps with Integer or Long numbers. */
    fun parse(raw: Any?): FromWatch {
        val map = raw as? Map<*, *> ?: return FromWatch.Unknown(raw)
        return when (map["t"]) {
            "hello" -> FromWatch.Hello(
                (map["v"] as? Number)?.toInt() ?: 1,
                position(map),
                (map["r"] as? Number)?.toInt() == 1,
                (map["g"] as? Number)?.toInt() == 1,
                map["kh"] as? String,
                (map["te"] as? Number)?.toLong(),
                (map["tr"] as? Number)?.toInt(),
            )
            "pos" -> FromWatch.Position(position(map))
            "bye" -> FromWatch.Bye((map["id"] as? Number)?.toInt(), (map["up"] as? Number)?.toInt(), map["why"] as? String, (map["sus"] as? Number)?.toInt() == 1)
            else -> FromWatch.Unknown(raw)
        }
    }

    fun toE5(p: LatLng): Pair<Int, Int> = (p.lat * 1e5).roundToInt() to (p.lng * 1e5).roundToInt()

    private fun position(map: Map<*, *>): LatLng? = position((map["la"] as? Number)?.toDouble(), (map["lo"] as? Number)?.toDouble())

    /** A position in lat·1e5 and lng·1e5; 0,0 is what the watch reports without a GPS fix. */
    private fun position(la: Double?, lo: Double?): LatLng? {
        if (la == null || lo == null) return null
        val p = LatLng(la / 1e5, lo / 1e5)
        return if (p.lat in -90.0..90.0 && p.lng in -180.0..180.0 && !(la == 0.0 && lo == 0.0)) p else null
    }
}
