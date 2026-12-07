package com.cubevg.navbridge

import android.content.Context

/**
 * The last map download error NavMap reported. A rejected Google Maps key (401/403) is the one worth explaining on
 * the phone: the watch only has room for "Map key issue — open NavBridge".
 */
object MapIssue {
    @Volatile
    var code: Int? = null
        private set
    @Volatile
    var at: Long = 0
        private set

    fun update(context: Context, code: Int) {
        if (code == -1) {   // NavMap's "no error" sentinel; other negative codes are real failures
            if (this.code != null) DebugLog.log("Map pictures are loading again")
            this.code = null
            return
        }
        if (this.code != code) {
            this.code = code
            this.at = System.currentTimeMillis()
            DebugLog.log("NavMap's last map error: $code")
            if (code == 401 || code == 403) {
                Prefs.setMapsKeyOk(context, false)
                DebugLog.log("Google rejected the map key: open HD maps in NavBridge and tap Test key")
            }
        }
    }

    fun clear() {
        code = null
    }

    val rejectedKey get() = code == 401 || code == 403
}
