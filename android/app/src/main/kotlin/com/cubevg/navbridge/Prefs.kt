package com.cubevg.navbridge

import android.content.Context
import com.cubevg.navmap.core.AccessDetour

/** How the user travels: picks the Routes API mode for the route line and the Google Maps navigation mode. */
enum class TravelMode(val routes: String?, val maps: Char?, val urlMode: String?) {
    AUTO(null, null, null),
    CAR("DRIVE", 'd', "driving"),
    MOTORBIKE("TWO_WHEELER", 'l', "two-wheeler"),
    BICYCLE("BICYCLE", 'b', "bicycling"),
    WALK("WALK", 'w', "walking"),
}

object Prefs {
    private fun prefs(context: Context) = context.getSharedPreferences("navbridge", Context.MODE_PRIVATE)

    fun travelMode(context: Context): TravelMode =
        prefs(context).getString("travel_mode", null)?.let { name -> TravelMode.entries.firstOrNull { it.name == name } }
            ?: TravelMode.AUTO

    fun setTravelMode(context: Context, mode: TravelMode) {
        prefs(context).edit().putString("travel_mode", mode.name).apply()
    }

    /**
     * The user's own Google Maps key, "" until set: the route line comes from the Routes API with it, and NavMap gets
     * it for the map pictures (see NavEndpoint.withMapsKey). It is pasted in
     * by the user; nothing is built in. Kept under its old name, from when only the route line used it.
     */
    fun mapsKey(context: Context): String = prefs(context).getString("routes_key", null)?.trim().orEmpty()

    fun setMapsKey(context: Context, key: String) {
        val trimmed = key.trim()
        prefs(context).edit().apply {
            putString("routes_key", trimmed)
            // A new key hasn't been tested; the old "ready" must not carry over.
            if (prefs(context).getString("routes_key", null).orEmpty() != trimmed) putBoolean("maps_key_ok", false)
        }.apply()
    }

    /** True after "Test key" has proved both Google calls work with the current key. */
    fun mapsKeyOk(context: Context): Boolean = prefs(context).getBoolean("maps_key_ok", false)

    fun setMapsKeyOk(context: Context, ok: Boolean) {
        prefs(context).edit().putBoolean("maps_key_ok", ok).apply()
    }

    /** Google API keys are "AIza" and 35 more characters. */
    fun looksLikeMapsKey(key: String) = MAPS_KEY.matches(key.trim())

    private val MAPS_KEY = Regex("AIza[0-9A-Za-z_-]{35}")

    /**
     * When the user agreed to Google's terms and to NavBridge using their location (System.currentTimeMillis), or 0.
     * Google requires express, prior and revocable consent before an app obtains or keeps anyone's location, so until
     * then NavBridge reads no position and NavMap gets no key (see NavEndpoint). Asked again if [CONSENT_VERSION] goes
     * up, which it should whenever what NavBridge does with the location changes.
     */
    fun consentedAt(context: Context): Long =
        if (prefs(context).getInt("consent_version", 0) >= CONSENT_VERSION) prefs(context).getLong("consent_at", 0) else 0

    fun consented(context: Context) = consentedAt(context) > 0

    fun setConsented(context: Context, agreed: Boolean) {
        prefs(context).edit().apply {
            if (agreed) {
                putInt("consent_version", CONSENT_VERSION)
                putLong("consent_at", System.currentTimeMillis())
            } else {
                remove("consent_version")
                remove("consent_at")
            }
        }.apply()
    }

    private const val CONSENT_VERSION = 1

    /** The paired watch's token (see WatchPairing), or null. */
    fun watchToken(context: Context): String? = prefs(context).getString("watch_token", null)

    fun setWatchToken(context: Context, token: String?) {
        prefs(context).edit().apply { if (token == null) remove("watch_token") else putString("watch_token", token) }.apply()
    }

    /** NavBridge 0.3's binder registration has been removed from Garmin Connect (see [CiqBridge]). */
    fun binderForgotten(context: Context): Boolean = prefs(context).getBoolean("binder_forgotten", false)

    fun setBinderForgotten(context: Context) {
        prefs(context).edit().putBoolean("binder_forgotten", true).apply()
    }

    /** Only admin (developer) can see debug logs and raw error traces. */
    fun isAdmin(context: Context): Boolean = prefs(context).getBoolean("admin_mode", false)

    fun setAdmin(context: Context, admin: Boolean) {
        prefs(context).edit().putBoolean("admin_mode", admin).apply()
    }


    // ---- NavMap trial, as reported by the watch ----

    fun trialKnown(context: Context): Boolean = prefs(context).getBoolean("trial_known", false)

    fun setTrialKnown(context: Context, known: Boolean) {
        prefs(context).edit().putBoolean("trial_known", known).apply()
    }

    fun trialUnlocked(context: Context): Boolean = prefs(context).getBoolean("trial_unlocked", false)

    fun setTrialUnlocked(context: Context, unlocked: Boolean) {
        prefs(context).edit().putBoolean("trial_unlocked", unlocked).apply()
    }

    /** Unix seconds, or 0 before the first navigation / after it is bought. */
    fun trialEndsAt(context: Context): Long = prefs(context).getLong("trial_ends_at", 0)

    fun setTrialEndsAt(context: Context, endsAt: Long) {
        prefs(context).edit().putLong("trial_ends_at", endsAt).apply()
    }

    fun trialDaysLeft(context: Context): Int = prefs(context).getInt("trial_days_left", 7)

    fun setTrialDaysLeft(context: Context, days: Int) {
        prefs(context).edit().putInt("trial_days_left", days).apply()
    }

    /** The last trial reminder posted ("2d", "1d", "ended"), so it isn't repeated. */
    fun trialLastNotice(context: Context): String = prefs(context).getString("trial_last_notice", null).orEmpty()

    fun setTrialLastNotice(context: Context, notice: String) {
        prefs(context).edit().putString("trial_last_notice", notice).apply()
    }

    /** First run is over: finished, skipped, or never needed. */
    fun onboarded(context: Context): Boolean = prefs(context).getBoolean("onboarded", false)

    fun setOnboarded(context: Context) {
        prefs(context).edit().putBoolean("onboarded", true).apply()
    }

    /** The screen last opened on the way to notification access: what [AccessDetour] shows next. */
    fun accessOpened(context: Context): AccessDetour.Opened =
        prefs(context).getString("access_opened", null)?.let { name -> AccessDetour.Opened.entries.firstOrNull { it.name == name } }
            ?: AccessDetour.Opened.NOTHING

    fun setAccessOpened(context: Context, opened: AccessDetour.Opened) {
        prefs(context).edit().putString("access_opened", opened.name).apply()
    }

    /** Battery saver mode: turn arrows and route polyline only, no static map downloads to save phone battery & data. */
    fun ecoMode(context: Context): Boolean = prefs(context).getBoolean("eco_mode", false)

    fun setEcoMode(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean("eco_mode", enabled).apply()
    }
}
