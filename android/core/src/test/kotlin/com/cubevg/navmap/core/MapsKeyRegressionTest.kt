package com.cubevg.navmap.core

import com.cubevg.navmap.core.Prop.alnum
import com.cubevg.navmap.core.Prop.chance
import com.cubevg.navmap.core.Prop.pick
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

/**
 * 1fa4ce6 (a fix inside the battery commit, not named in its message): when the Google Maps key was removed in
 * NavBridge, a watch that still had the old one was never told, and kept using it. Property: whatever key the watch
 * has and the phone has, after one answered poll the watch's key matches the phone's (none for none), and an
 * up-to-date watch is not sent the key again.
 */
class MapsKeyRegressionTest {
    /** "" is no key. */
    data class Keys(val watch: String, val phone: String)

    private fun key(r: kotlin.random.Random) = "AIza" + r.alnum(35, 35)

    private fun keys(r: kotlin.random.Random): Keys {
        val phone = if (r.chance(0.3)) "" else key(r)
        val watch = r.pick("", phone, key(r))
        return Keys(watch, phone)
    }

    private fun tail(key: String) = if (key.isEmpty()) "none" else key.takeLast(6)

    @Test
    fun oneAnsweredPollBringsTheWatchsKeyInLineWithThePhone() = Prop.forAll("watch key follows the phone's", gen = ::keys) { k ->
        val reply = NavEndpoint.withMapsKey(mapOf("t" to "idle"), tail(k.watch), k.phone)
        // NavMap takes "mk" as its new key, "none" as no key.
        val after = when (val mk = reply["mk"]) {
            null -> k.watch
            "none" -> ""
            else -> mk as String
        }
        assertEquals("the watch's key after the poll", tail(k.phone), tail(after))
        if (tail(k.watch) == tail(k.phone)) assertFalse("sent a key the watch already has", reply.containsKey("mk"))
        assertEquals("idle", reply["t"])
    }
}
