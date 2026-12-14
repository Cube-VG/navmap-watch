package com.cubevg.navmap.core

/**
 * Turning on notification access where Android restricts it. Since Android 13, an app installed from a file gets a
 * "Restricted setting" dialog instead of the switch, until the user allows it once in the app's App info (⋮ menu).
 * Android doesn't let the app read whether it is restricted, so NavBridge goes by what the user last opened: each
 * return without access shows the next step.
 */
enum class AccessDetour {
    /** Nothing in the way: access is on, or this install isn't restricted. */
    NONE,

    /** Not tried yet: open the switch, and come back if Android refuses it. */
    FIRST_TRY,

    /** Opened the switch and came back without access: Android refused it, so allow restricted settings in App info. */
    UNLOCK,

    /** Came back from App info: the switch should work now. */
    TRY_AGAIN,
    ;

    /** The screen the user last left NavBridge for, on the way to access. */
    enum class Opened { NOTHING, ACCESS, APP_INFO }

    companion object {
        fun of(restricted: Boolean, granted: Boolean, lastOpened: Opened): AccessDetour = when {
            !restricted || granted -> NONE
            lastOpened == Opened.ACCESS -> UNLOCK
            lastOpened == Opened.APP_INFO -> TRY_AGAIN
            else -> FIRST_TRY
        }
    }
}
