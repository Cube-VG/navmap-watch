package com.cubevg.navmap.core

import com.cubevg.navmap.core.AccessDetour.Opened
import org.junit.Assert.assertEquals
import org.junit.Test

class AccessDetourTest {
    @Test
    fun aRestrictedInstallIsWalkedThroughTheUnlockOneStepAtATime() {
        assertEquals(AccessDetour.FIRST_TRY, AccessDetour.of(restricted = true, granted = false, lastOpened = Opened.NOTHING))
        // Back from the switch without access: Android said "Restricted setting".
        assertEquals(AccessDetour.UNLOCK, AccessDetour.of(restricted = true, granted = false, lastOpened = Opened.ACCESS))
        // Back from App info: the switch is next, not App info again.
        assertEquals(AccessDetour.TRY_AGAIN, AccessDetour.of(restricted = true, granted = false, lastOpened = Opened.APP_INFO))
    }

    @Test
    fun noDetourOnceAccessIsOnOrWhereAndroidDoesNotRestrictIt() {
        for (opened in Opened.entries) {
            assertEquals(AccessDetour.NONE, AccessDetour.of(restricted = true, granted = true, lastOpened = opened))
            assertEquals(AccessDetour.NONE, AccessDetour.of(restricted = false, granted = false, lastOpened = opened))
        }
    }
}
