package com.cubevg.navbridge

import android.content.Context

/**
 * The NavMap trial, as the watch reports it in its polls: when it ends, how many days are left, and whether the app
 * has been bought. NavBridge never decides the trial; it mirrors the watch (which Garmin enforces) so the phone can
 * show a status card and remind the user before the app stops opening.
 *
 * Reminders are checked by [NavBridgeService] every 15 minutes rather than armed as alarms: the service is already
 * running with the screen off, and a check cannot be deferred by Doze the way an inexact alarm can.
 */
object TrialState {
    const val DAY_MS = 24 * 60 * 60 * 1000L

    /** The watch said where the trial stands. A null/0 end means it hasn't started; a negative days left means bought. */
    fun update(context: Context, endsAt: Long?, daysLeft: Int?) {
        // Older NavMap versions send neither: leave the card as "7 days free" rather than pretend to know.
        if (endsAt == null && daysLeft == null) return
        if (daysLeft != null && daysLeft < 0) {
            if (!Prefs.trialUnlocked(context)) {
                Prefs.setTrialUnlocked(context, true)
                Prefs.setTrialEndsAt(context, 0)
                Prefs.setTrialDaysLeft(context, -1)
                Prefs.setTrialKnown(context, true)
                Prefs.setTrialLastNotice(context, "")
                Alerts.clearTrial(context)
                DebugLog.log("NavMap is unlocked")
            }
            return
        }
        // A watch that reports a trial isn't unlocked, whatever an earlier one said: the user changed watches.
        if (Prefs.trialUnlocked(context)) {
            Prefs.setTrialUnlocked(context, false)
            DebugLog.log("This NavMap is on its trial")
        }
        if (!Prefs.trialKnown(context)) Prefs.setTrialKnown(context, true)
        val previous = Prefs.trialEndsAt(context)
        if (endsAt == null || endsAt <= 0) {
            // Not started yet: the watch starts it on the first navigation.
            if (previous != 0L) {
                Prefs.setTrialEndsAt(context, 0)
                Prefs.setTrialLastNotice(context, "")
                Alerts.clearTrial(context)
            }
            val days = daysLeft ?: 7
            if (Prefs.trialDaysLeft(context) != days) Prefs.setTrialDaysLeft(context, days)
            return
        }
        val days = daysLeft ?: daysLeftNow(endsAt)
        if (previous != endsAt) {
            Prefs.setTrialEndsAt(context, endsAt)
            Prefs.setTrialLastNotice(context, "")
            DebugLog.log("NavMap trial ends at ${java.util.Date(endsAt * 1000)}")
        }
        if (Prefs.trialDaysLeft(context) != days) Prefs.setTrialDaysLeft(context, days)
        check(context)
    }

    /** Posts at most one 2-day, 1-day and ended reminder for the current trial. */
    fun check(context: Context) {
        if (unlocked(context) || !known(context)) return
        val end = endsAt(context)
        if (end <= 0) return
        val now = System.currentTimeMillis()
        val days = daysLeft(context)
        val notice = when {
            now >= end * 1000 -> "ended"
            days <= 1 -> "1d"
            days <= 2 -> "2d"
            else -> return
        }
        if (Prefs.trialLastNotice(context) == notice) return
        // Only remember it once it actually posted: if notifications are off, the next check tries again.
        if (Alerts.trialReminder(context, notice)) {
            Prefs.setTrialLastNotice(context, notice)
            DebugLog.log("Trial reminder: $notice")
        }
    }

    fun known(context: Context) = Prefs.trialKnown(context)
    fun unlocked(context: Context) = Prefs.trialUnlocked(context)
    fun endsAt(context: Context) = Prefs.trialEndsAt(context)
    fun started(context: Context) = endsAt(context) > 0
    fun ended(context: Context) = started(context) && System.currentTimeMillis() >= endsAt(context) * 1000

    /** Days left, computed from the end date so it keeps counting while the watch is away. */
    fun daysLeft(context: Context): Int {
        if (unlocked(context)) return -1
        val end = endsAt(context)
        if (end <= 0) return Prefs.trialDaysLeft(context).coerceIn(0, 7).let { if (it <= 0) 7 else it }
        return daysLeftNow(end)
    }

    private fun daysLeftNow(endsAt: Long): Int {
        val ms = endsAt * 1000 - System.currentTimeMillis()
        if (ms <= 0) return 0
        return ((ms + DAY_MS - 1) / DAY_MS).toInt().coerceIn(0, 7)
    }

    /** For tests and the support mail. */
    fun describe(context: Context): String = when {
        unlocked(context) -> "unlocked"
        !known(context) -> "not reported yet"
        !started(context) -> "starts on first navigation"
        ended(context) -> "ended"
        else -> "${daysLeft(context)} days left"
    }
}
