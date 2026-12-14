package com.cubevg.navbridge

import android.content.res.ColorStateList
import android.view.View
import android.widget.ImageView
import android.widget.TextView
import androidx.core.view.isVisible
import com.cubevg.navmap.core.AccessDetour
import com.cubevg.navmap.core.Readiness
import com.cubevg.navmap.core.Readiness.Blocker
import com.google.android.material.bottomnavigation.BottomNavigationView
import com.google.android.material.button.MaterialButton
import com.google.android.material.chip.ChipGroup
import com.google.android.material.materialswitch.MaterialSwitch
import com.google.android.material.progressindicator.LinearProgressIndicator

/** Everything the four tabs show, read from the app in one go so a screen can be drawn from made-up values too. */
data class UiState(
    val readiness: Readiness,
    val ride: Ride,
    val setup: Setup,
    val watch: Watch,
    val trial: Trial,
    val canBuy: Boolean,
    val travelMode: TravelMode,
    val eco: Boolean,
    val version: String,
    val admin: Admin? = null,
    /** The first-run step on screen, 0 to 2, or null once it is over. */
    val firstRun: Int? = null,
) {
    data class Ride(
        val status: String,
        val distance: String?,
        val instruction: String?,
        val trip: String?,
        val watchShowing: Boolean,
        val demo: Boolean,
    )

    enum class Key { NONE, UNTESTED, WORKING, REJECTED }

    data class Setup(
        val agreedOn: String?,
        val access: Readiness.Access,
        val accessDetour: AccessDetour,
        val notificationsOn: Boolean,
        val key: Key,
    )

    data class Watch(
        val garmin: Readiness.Garmin,
        val name: String?,
        val known: Int,
        val connected: Boolean,
        val navMapInstalled: Boolean?,
        val navMapVersion: String?,
        val navMapOpen: Boolean,
        val navMapRefused: Boolean,
        val details: String,
    )

    sealed interface Trial {
        /** The watch hasn't said, or the trial hasn't started. */
        data object NotStarted : Trial
        data class Active(val daysLeft: Int, val endsOn: String) : Trial
        data object Ended : Trial
        data object Unlocked : Trial
    }

    data class Admin(val lastNotification: String, val log: String)
}

/** What a tap asks for. [MainActivity] carries each out; the screen itself changes nothing in the app. */
enum class Action {
    AGREE, OPEN_ACCESS, APP_INFO, INSTALL_GARMIN, OPEN_GARMIN, REFRESH_WATCH, GET_NAVMAP, PAIR_AGAIN, DEMO, OPEN_ON_WATCH,
    ALLOW_NOTIFICATIONS, EDIT_KEY, UNLOCK, UNLOCK_HELP, ALREADY_PAID, WITHDRAW, READ_TERMS, PRIVACY_POLICY, HELP,
    BATTERY_HELP, COPY_LOG, EXIT_ADMIN, TITLE_TAP, FIRST_RUN_PRIMARY, FIRST_RUN_SECONDARY,
}

/** Draws a [UiState] onto activity_main. Knows nothing of NavSession or Garmin: only the state it is handed. */
class MainScreen(
    private val root: View,
    private val onAction: (Action) -> Unit,
    onTravelMode: (TravelMode) -> Unit,
    onEco: (Boolean) -> Unit,
) {
    private val context = root.context
    private val nav: BottomNavigationView = root.findViewById(R.id.bottom_nav)
    private val tabs = mapOf(
        R.id.tab_item_ride to R.id.tab_ride,
        R.id.tab_item_watch to R.id.tab_watch,
        R.id.tab_item_setup to R.id.tab_setup,
        R.id.tab_item_you to R.id.tab_you,
    )
    private val modeChips = mapOf(
        TravelMode.AUTO to R.id.mode_auto,
        TravelMode.CAR to R.id.mode_car,
        TravelMode.MOTORBIKE to R.id.mode_motorbike,
        TravelMode.BICYCLE to R.id.mode_bicycle,
        TravelMode.WALK to R.id.mode_walk,
    )
    private val modes: ChipGroup = root.findViewById(R.id.modes)
    private val eco: MaterialSwitch = root.findViewById(R.id.eco_mode_switch)
    private var detailsOpen = false
    private var binding = false // true while render() sets the chips and the switch, which fire their listeners
    private var firstRun = false

    private val garmin = Row(R.id.row_garmin, R.string.row_garmin)
    private val watch = Row(R.id.row_watch, R.string.row_watch)
    private val navMap = Row(R.id.row_navmap, R.string.row_navmap)
    private val terms = Row(R.id.row_terms, R.string.row_terms)
    private val access = Row(R.id.row_access, R.string.row_access)
    private val link = Row(R.id.row_link, R.string.row_link)
    private val notifications = Row(R.id.row_notifications, R.string.row_notifications)
    private val key = Row(R.id.row_key, R.string.row_key)
    private val youKey = Row(R.id.row_you_key, R.string.row_key)
    private val agreement = Row(R.id.row_agreement, R.string.row_agreement)
    private val uses = Row(R.id.row_uses, R.string.row_uses)
    private val policy = Row(R.id.row_policy, R.string.row_policy)
    private val help = Row(R.id.row_help, R.string.row_help)

    init {
        nav.setOnItemSelectedListener { item ->
            showTab(item.itemId)
            true
        }
        click(R.id.app_title, Action.TITLE_TAP)
        click(R.id.riding_button, Action.OPEN_ON_WATCH)
        click(R.id.demo, Action.DEMO)
        click(R.id.pair_watch, Action.PAIR_AGAIN)
        click(R.id.battery_help, Action.BATTERY_HELP)
        click(R.id.access_tip_button, Action.APP_INFO)
        click(R.id.trial_unlock, Action.UNLOCK)
        click(R.id.trial_help, Action.UNLOCK_HELP)
        click(R.id.trial_paid, Action.ALREADY_PAID)
        click(R.id.copy_log, Action.COPY_LOG)
        click(R.id.exit_admin, Action.EXIT_ADMIN)
        click(R.id.onb_primary, Action.FIRST_RUN_PRIMARY)
        click(R.id.onb_secondary, Action.FIRST_RUN_SECONDARY)
        root.findViewById<View>(R.id.note_trial).setOnClickListener { nav.selectedItemId = R.id.tab_item_you }
        root.findViewById<View>(R.id.note_notifications).setOnClickListener { nav.selectedItemId = R.id.tab_item_setup }
        root.findViewById<View>(R.id.note_key).setOnClickListener { nav.selectedItemId = R.id.tab_item_setup }
        root.findViewById<View>(R.id.watch_details_toggle).setOnClickListener {
            detailsOpen = !detailsOpen
            renderDetails()
        }
        modes.setOnCheckedStateChangeListener { _, checked ->
            val mode = modeChips.entries.firstOrNull { it.value == checked.firstOrNull() }?.key
            if (!binding && mode != null) onTravelMode(mode)
        }
        eco.setOnCheckedChangeListener { _, on -> if (!binding) onEco(on) }
    }

    private fun click(id: Int, action: Action) = root.findViewById<View>(id).setOnClickListener { onAction(action) }

    private fun showTab(itemId: Int) {
        val target = tabs.getValue(itemId)
        tabs.values.forEach { root.findViewById<View>(it).isVisible = !firstRun && it == target }
    }

    fun render(s: UiState) {
        renderFirstRun(s)
        renderRide(s)
        renderWatch(s.watch)
        renderSetup(s)
        renderYou(s)
    }

    // ---- First run ----

    private fun renderFirstRun(s: UiState) {
        firstRun = s.firstRun != null
        root.findViewById<View>(R.id.onboarding).isVisible = firstRun
        nav.isVisible = !firstRun
        showTab(nav.selectedItemId)
        val step = s.firstRun ?: return
        text(R.id.onb_step, context.getString(R.string.onb_step, step + 1))
        val title = root.findViewById<TextView>(R.id.onb_title)
        val body = root.findViewById<TextView>(R.id.onb_body)
        val primary = root.findViewById<MaterialButton>(R.id.onb_primary)
        val secondary = root.findViewById<MaterialButton>(R.id.onb_secondary)
        when (step) {
            0 -> {
                title.setText(R.string.onb1_title)
                body.text = Consent.text()
                Consent.linkify(body)
                primary.setText(R.string.onb1_primary)
                secondary.setText(R.string.not_now)
            }
            1 -> {
                val on = s.setup.access == Readiness.Access.ON
                val detour = s.setup.accessDetour
                title.setText(
                    when (detour) {
                        AccessDetour.UNLOCK -> R.string.onb2_unlock_title
                        AccessDetour.TRY_AGAIN -> R.string.onb2_again_title
                        else -> R.string.onb2_title
                    },
                )
                body.text = when (detour) {
                    AccessDetour.UNLOCK -> str(R.string.access_unlock_steps)
                    AccessDetour.TRY_AGAIN -> str(R.string.onb2_again_body)
                    AccessDetour.FIRST_TRY -> str(R.string.onb2_body) + "\n\n" + str(R.string.access_heads_up)
                    AccessDetour.NONE -> str(R.string.onb2_body)
                }
                primary.setText(
                    when {
                        on -> R.string.next
                        detour == AccessDetour.UNLOCK -> R.string.open_app_info
                        else -> R.string.onb2_primary
                    },
                )
                secondary.setText(if (on) R.string.onb2_done else R.string.skip)
                secondary.isEnabled = !on
            }
            else -> {
                title.setText(R.string.onb3_title)
                body.setText(R.string.onb3_body)
                primary.setText(R.string.demo_start)
                secondary.setText(R.string.done)
                secondary.isEnabled = true
            }
        }
    }

    // ---- Ride ----

    /** One blocker as the Ride card says it: title, detail, button and what the button does. */
    private class FixText(val title: String, val detail: Int, val button: Int, val action: Action)

    private fun fixText(what: Blocker, s: UiState): FixText = when (what) {
        Blocker.TERMS -> FixText(str(R.string.fix_terms_title), R.string.fix_terms_detail, R.string.fix_terms_button, Action.AGREE)
        Blocker.ACCESS_OFF -> if (s.setup.accessDetour == AccessDetour.UNLOCK) {
            FixText(str(R.string.fix_unlock_title), R.string.fix_unlock_detail, R.string.open_app_info, Action.APP_INFO)
        } else {
            FixText(str(R.string.fix_access_title), R.string.fix_access_detail, R.string.fix_access_button, Action.OPEN_ACCESS)
        }
        Blocker.ACCESS_STUCK -> FixText(str(R.string.fix_stuck_title), R.string.fix_stuck_detail, R.string.fix_stuck_button, Action.OPEN_ACCESS)
        Blocker.GARMIN_MISSING ->
            FixText(str(R.string.fix_garmin_missing_title), R.string.fix_garmin_missing_detail, R.string.fix_garmin_missing_button, Action.INSTALL_GARMIN)
        Blocker.GARMIN_NOT_ANSWERING ->
            FixText(str(R.string.fix_garmin_silent_title), R.string.fix_garmin_silent_detail, R.string.fix_garmin_silent_button, Action.OPEN_GARMIN)
        Blocker.GARMIN_UPDATE ->
            FixText(str(R.string.fix_garmin_update_title), R.string.fix_garmin_update_detail, R.string.fix_garmin_update_button, Action.INSTALL_GARMIN)
        Blocker.NO_WATCH -> FixText(str(R.string.fix_no_watch_title), R.string.fix_no_watch_detail, R.string.fix_no_watch_button, Action.OPEN_GARMIN)
        Blocker.WATCH_AWAY -> FixText(
            s.watch.name?.let { context.getString(R.string.fix_away_title, it) } ?: str(R.string.fix_away_title_unnamed),
            R.string.fix_away_detail,
            R.string.fix_away_button,
            Action.REFRESH_WATCH,
        )
        Blocker.NAVMAP_MISSING ->
            FixText(str(R.string.fix_navmap_missing_title), R.string.fix_navmap_missing_detail, R.string.fix_navmap_missing_button, Action.GET_NAVMAP)
        Blocker.NAVMAP_NOT_PAIRED -> FixText(str(R.string.fix_pair_title), R.string.fix_pair_detail, R.string.fix_pair_button, Action.PAIR_AGAIN)
    }

    private fun renderRide(s: UiState) {
        val r = s.readiness
        val fix = (r as? Readiness.Fix)?.what
        val (headline, sub) = when {
            r is Readiness.Riding && s.ride.demo -> R.string.ride_demo_headline to str(R.string.ride_demo_sub)
            r is Readiness.Riding -> R.string.ride_riding_headline to s.ride.status
            r is Readiness.Ready -> R.string.ride_ready_headline to str(R.string.ride_ready_sub)
            r is Readiness.Checking -> R.string.ride_checking_headline to str(R.string.ride_checking_sub)
            fix == Blocker.WATCH_AWAY -> R.string.ride_away_headline to str(R.string.ride_away_sub)
            else -> R.string.ride_fix_headline to str(R.string.ride_fix_sub)
        }
        text(R.id.ride_headline, str(headline))
        text(R.id.ride_sub, sub)

        root.findViewById<View>(R.id.card_fix).isVisible = fix != null
        if (fix != null) {
            val t = fixText(fix, s)
            text(R.id.fix_title, t.title)
            text(R.id.fix_detail, str(t.detail))
            root.findViewById<MaterialButton>(R.id.fix_button).apply {
                setText(t.button)
                setOnClickListener { onAction(t.action) }
            }
        }

        root.findViewById<View>(R.id.card_ready).isVisible = r is Readiness.Ready
        text(R.id.ready_watch, s.watch.name?.let { context.getString(R.string.ride_ready_watch, it) } ?: str(R.string.ride_ready_watch_unnamed))

        val riding = r is Readiness.Riding
        root.findViewById<View>(R.id.card_riding).isVisible = riding
        if (riding) {
            val ride = s.ride
            text(R.id.riding_distance, ride.distance ?: str(if (ride.instruction == null) R.string.riding_ending else R.string.riding_no_distance))
            optional(R.id.riding_instruction, ride.instruction)
            optional(R.id.riding_trip, ride.trip)
            // The headline already carries the status of a real ride; a demo's headline doesn't.
            optional(R.id.riding_status, ride.status.takeIf { ride.demo })
            root.findViewById<MaterialButton>(R.id.riding_button).apply {
                isVisible = ride.demo || !ride.watchShowing
                setText(if (ride.demo) R.string.demo_stop else R.string.open_on_watch)
                setOnClickListener { onAction(if (ride.demo) Action.DEMO else Action.OPEN_ON_WATCH) }
            }
        }

        // Warnings never block, and stay out of the way of something that does.
        val calm = fix == null
        optional(
            R.id.note_trial,
            when (val t = s.trial) {
                UiState.Trial.Unlocked -> null
                UiState.Trial.NotStarted -> str(R.string.note_trial_free)
                UiState.Trial.Ended -> str(R.string.note_trial_ended)
                is UiState.Trial.Active -> context.getString(R.string.note_trial_days, days(t.daysLeft))
            }.takeIf { calm },
        )
        optional(R.id.note_notifications, str(R.string.note_notifications).takeIf { calm && !s.setup.notificationsOn })
        optional(
            R.id.note_key,
            when (s.setup.key) {
                UiState.Key.REJECTED -> str(R.string.note_key_rejected)
                UiState.Key.NONE -> str(R.string.note_key_none).takeIf { r is Readiness.Ready && !s.eco }
                else -> null
            }.takeIf { calm },
        )
    }

    private fun days(left: Int) = if (left <= 1) str(R.string.days_left_one) else context.getString(R.string.days_left_many, left)

    // ---- Watch ----

    private fun renderWatch(w: UiState.Watch) {
        when (w.garmin) {
            Readiness.Garmin.READY -> garmin.set(Mark.OK, str(R.string.row_garmin_ready))
            Readiness.Garmin.CHECKING -> garmin.set(Mark.WAIT, str(R.string.row_garmin_checking))
            Readiness.Garmin.MISSING -> garmin.set(Mark.TODO, str(R.string.fix_garmin_missing_title), R.string.install, Action.INSTALL_GARMIN)
            Readiness.Garmin.NOT_ANSWERING -> garmin.set(Mark.TODO, str(R.string.fix_garmin_silent_detail), R.string.open, Action.OPEN_GARMIN)
            Readiness.Garmin.NEEDS_UPDATE -> garmin.set(Mark.TODO, str(R.string.fix_garmin_update_detail), R.string.update, Action.INSTALL_GARMIN)
        }
        watch.title(w.name ?: str(R.string.row_watch))
        when {
            w.connected -> watch.set(Mark.OK, str(R.string.row_watch_connected))
            w.garmin != Readiness.Garmin.READY -> watch.set(Mark.WAIT, str(R.string.row_watch_unknown))
            w.known == 0 -> watch.set(Mark.TODO, str(R.string.row_watch_none), R.string.open, Action.OPEN_GARMIN)
            else -> watch.set(Mark.TODO, str(R.string.row_watch_away), R.string.refresh, Action.REFRESH_WATCH)
        }
        when {
            w.navMapRefused -> navMap.set(Mark.TODO, str(R.string.row_navmap_refused), R.string.pair_again, Action.PAIR_AGAIN)
            w.navMapOpen -> navMap.set(Mark.OK, str(R.string.row_navmap_open))
            w.navMapInstalled == true -> navMap.set(Mark.OK, context.getString(R.string.row_navmap_installed, w.navMapVersion ?: "?"))
            w.navMapInstalled == false -> navMap.set(Mark.TODO, str(R.string.row_navmap_missing), R.string.install, Action.GET_NAVMAP)
            else -> navMap.set(Mark.WAIT, str(R.string.row_navmap_unknown))
        }
        text(R.id.watch_details, w.details)
        renderDetails()
    }

    private fun renderDetails() {
        root.findViewById<View>(R.id.watch_details).isVisible = detailsOpen
        root.findViewById<View>(R.id.pair_watch).isVisible = detailsOpen
        root.findViewById<MaterialButton>(R.id.watch_details_toggle).setText(if (detailsOpen) R.string.details_hide else R.string.details_show)
    }

    // ---- Setup ----

    private fun renderSetup(s: UiState) {
        val setup = s.setup
        val agreed = setup.agreedOn != null
        if (agreed) {
            terms.set(Mark.OK, context.getString(R.string.row_terms_done, setup.agreedOn))
        } else {
            terms.set(Mark.TODO, str(R.string.row_terms_todo), R.string.read, Action.AGREE)
        }
        when (setup.access) {
            Readiness.Access.ON -> access.set(Mark.OK, str(R.string.row_access_on))
            Readiness.Access.STARTING -> access.set(Mark.WAIT, str(R.string.row_access_starting))
            Readiness.Access.STUCK -> access.set(Mark.TODO, str(R.string.row_access_stuck), R.string.fix, Action.OPEN_ACCESS)
            Readiness.Access.OFF -> access.set(Mark.TODO, str(R.string.row_access_todo), R.string.allow, Action.OPEN_ACCESS)
        }
        // The tip belongs to the row above it, once Android has refused the switch.
        root.findViewById<View>(R.id.access_tip).isVisible = setup.accessDetour == AccessDetour.UNLOCK

        // The watch link is fine when nothing between Garmin Connect and NavMap is the thing to fix.
        val r = s.readiness
        val linkBroken = (r as? Readiness.Fix)?.what?.let { it != Blocker.TERMS && it != Blocker.ACCESS_OFF && it != Blocker.ACCESS_STUCK } == true
        val w = s.watch
        val linkOk = !linkBroken && !w.navMapRefused &&
            (w.navMapOpen || (w.garmin == Readiness.Garmin.READY && w.connected && w.navMapInstalled == true))
        val linkKnownBad = linkBroken || w.navMapRefused || w.garmin == Readiness.Garmin.MISSING ||
            w.garmin == Readiness.Garmin.NOT_ANSWERING || w.garmin == Readiness.Garmin.NEEDS_UPDATE ||
            (w.garmin == Readiness.Garmin.READY && (!w.connected || w.navMapInstalled == false))
        when {
            linkOk -> link.set(Mark.OK, str(R.string.row_link_ok))
            linkKnownBad -> link.set(Mark.TODO, str(R.string.row_link_todo), R.string.see) { nav.selectedItemId = R.id.tab_item_watch }
            else -> link.set(Mark.WAIT, str(R.string.row_link_checking))
        }
        val done = listOf(agreed, setup.access == Readiness.Access.ON, linkOk).count { it }
        text(R.id.setup_progress, context.getString(R.string.setup_progress, done, 3))
        root.findViewById<LinearProgressIndicator>(R.id.setup_bar).setProgressCompat(done, false)

        if (setup.notificationsOn) {
            notifications.set(Mark.OK, str(R.string.row_notifications_on))
        } else {
            notifications.set(Mark.EXTRA, str(R.string.row_notifications_todo), R.string.allow, Action.ALLOW_NOTIFICATIONS)
        }
        for (row in listOf(key, youKey)) {
            when (setup.key) {
                UiState.Key.NONE -> row.set(Mark.EXTRA, str(R.string.row_key_none), R.string.add, Action.EDIT_KEY)
                UiState.Key.UNTESTED -> row.set(Mark.EXTRA, str(R.string.row_key_untested), R.string.test, Action.EDIT_KEY)
                UiState.Key.WORKING -> row.set(Mark.OK, str(R.string.row_key_working), R.string.change, Action.EDIT_KEY)
                UiState.Key.REJECTED -> row.set(Mark.TODO, str(R.string.row_key_rejected), R.string.fix, Action.EDIT_KEY)
            }
        }
    }

    // ---- You ----

    private fun renderYou(s: UiState) {
        val (title, detail) = when (val t = s.trial) {
            UiState.Trial.NotStarted -> str(R.string.trial_unknown_title) to str(R.string.trial_unknown_detail)
            is UiState.Trial.Active ->
                context.getString(R.string.trial_active_title, days(t.daysLeft)) to context.getString(R.string.trial_active_detail, t.endsOn)
            UiState.Trial.Ended -> str(R.string.trial_ended_title) to str(R.string.trial_ended_detail)
            UiState.Trial.Unlocked -> str(R.string.trial_unlocked_title) to str(R.string.trial_unlocked_detail)
        }
        text(R.id.trial_title, title)
        text(R.id.trial_detail, detail)
        // Nothing is sold where the store's own rules say it can't be: no price, no button.
        val selling = s.canBuy && s.trial != UiState.Trial.Unlocked
        optional(R.id.trial_buy, context.getString(R.string.trial_buy_line, str(R.string.price_once)).takeIf { selling })
        root.findViewById<View>(R.id.trial_unlock).isVisible = selling
        root.findViewById<View>(R.id.trial_links).isVisible = selling

        binding = true
        modes.check(modeChips.getValue(s.travelMode))
        eco.isChecked = s.eco
        binding = false

        val agreedOn = s.setup.agreedOn
        if (agreedOn != null) {
            agreement.set(Mark.OK, context.getString(R.string.row_terms_done, agreedOn), R.string.withdraw, Action.WITHDRAW)
        } else {
            agreement.set(Mark.TODO, str(R.string.row_agreement_none), R.string.read, Action.AGREE)
        }
        uses.set(Mark.NONE, str(R.string.row_uses_detail), R.string.read, Action.READ_TERMS)
        policy.set(Mark.NONE, str(R.string.row_policy_detail), R.string.open, Action.PRIVACY_POLICY)
        help.set(Mark.NONE, StoreLinks.SUPPORT_EMAIL, R.string.open, Action.HELP)
        text(R.id.version, context.getString(R.string.version, s.version))

        root.findViewById<View>(R.id.card_last_notification).isVisible = s.admin != null
        root.findViewById<View>(R.id.card_log).isVisible = s.admin != null
        s.admin?.let {
            text(R.id.last_notification, it.lastNotification)
            text(R.id.log, it.log)
        }
    }

    // ---- Small helpers ----

    private fun str(id: Int): String = context.getString(id)

    private fun text(id: Int, value: String) {
        val view = root.findViewById<TextView>(id)
        if (view.text.toString() != value) view.text = value
    }

    /** A line that is only there when it has something to say. */
    private fun optional(id: Int, value: String?) {
        root.findViewById<View>(id).isVisible = value != null
        if (value != null) text(id, value)
    }

    /** The state a row shows, by icon shape as well as colour. */
    private enum class Mark(val icon: Int, val color: Int) {
        OK(R.drawable.ic_check_circle_24dp, R.color.step_done),
        TODO(R.drawable.ic_error_outline_24dp, R.color.step_todo),
        EXTRA(R.drawable.ic_circle_outline_24dp, R.color.step_optional),
        WAIT(R.drawable.ic_refresh_24dp, R.color.step_optional),
        NONE(R.drawable.ic_open_in_new_24dp, R.color.step_optional),
    }

    private inner class Row(id: Int, title: Int) {
        private val view: View = root.findViewById(id)
        private val icon: ImageView = view.findViewById(R.id.row_icon)
        private val titleView: TextView = view.findViewById(R.id.row_title)
        private val detail: TextView = view.findViewById(R.id.row_detail)
        private val button: MaterialButton = view.findViewById(R.id.row_button)

        init {
            titleView.setText(title)
        }

        fun title(value: String) {
            if (titleView.text.toString() != value) titleView.text = value
        }

        fun set(mark: Mark, detailText: String, buttonText: Int? = null, action: Action) = set(mark, detailText, buttonText) { onAction(action) }

        fun set(mark: Mark, detailText: String, buttonText: Int? = null, onClick: (() -> Unit)? = null) {
            icon.setImageResource(mark.icon)
            icon.imageTintList = ColorStateList.valueOf(context.getColor(mark.color))
            if (detail.text.toString() != detailText) detail.text = detailText
            button.isVisible = buttonText != null
            if (buttonText != null) {
                button.setText(buttonText)
                button.setOnClickListener { onClick?.invoke() }
            }
        }
    }
}
