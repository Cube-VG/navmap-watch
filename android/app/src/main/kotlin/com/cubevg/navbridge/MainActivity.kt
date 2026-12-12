package com.cubevg.navbridge

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import com.google.android.material.bottomnavigation.BottomNavigationView
import android.view.View
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationManagerCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import com.cubevg.navmap.core.NavKind
import com.google.android.material.button.MaterialButton
import com.google.android.material.chip.ChipGroup
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout
import java.text.DateFormat
import java.util.Date

/** Setup checklist, watch status, the simulator, privacy and terms, and the log. */
class MainActivity : AppCompatActivity() {
    private val main = Handler(Looper.getMainLooper())
    private val garminConnect = "com.garmin.android.apps.connectmobile"

    /** How often [tick] redraws: every second while a ride, a simulator run or a connection is live, else slower. */
    private val TICK_LIVE_MS = 1_000L
    private val TICK_IDLE_MS = 5_000L

    /** The Crashlytics custom keys last sent, so the redraw loop doesn't rewrite values that haven't changed. */
    private var crashKeys: Triple<Boolean, Boolean, String>? = null

    private lateinit var sessionStatus: TextView
    private lateinit var sessionDetail: TextView
    private lateinit var simulate: MaterialButton
    private lateinit var watchStatus: TextView
    private lateinit var routeStatus: TextView
    private lateinit var keyLayout: TextInputLayout
    private lateinit var keyInput: TextInputEditText
    private lateinit var keySave: MaterialButton
    private lateinit var keyHelp: MaterialButton
    private lateinit var keyCancel: MaterialButton
    private lateinit var keySavedRow: View
    private lateinit var keyEditor: View
    private lateinit var keySavedIcon: ImageView
    private lateinit var keySavedTitle: TextView
    private lateinit var keySavedDetail: TextView
    private lateinit var cardTrial: View
    private lateinit var trialTitle: TextView
    private lateinit var trialStatus: TextView
    private lateinit var trialDetail: TextView
    private lateinit var trialUnlock: MaterialButton
    private lateinit var setupStatus: TextView
    private lateinit var bottomNav: BottomNavigationView
    private lateinit var rideCheckIcon: ImageView
    private lateinit var rideCheckTitle: TextView
    private lateinit var rideCheckDetail: TextView
    private lateinit var rideTrial: View
    private lateinit var rideTrialText: TextView
    private lateinit var lastNotification: TextView
    private lateinit var privacyStatus: TextView
    private lateinit var privacyButton: MaterialButton
    private lateinit var log: TextView
    private lateinit var cardLastNotification: View
    private lateinit var cardLog: View

    private lateinit var consent: Step
    private lateinit var access: Step
    private lateinit var restricted: Step
    private lateinit var notifications: Step
    private lateinit var keyStep: Step

    private var titleClicks = 0
    private var lastTitleClick = 0L
    private var keyDialogOpen = false

    /** True while the user is changing a key they already have; a saved key shows a summary instead. */
    private var editingKey = false

    private val askPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { render() }

    // Asked by itself once each time NavBridge opens, until the user agrees; after "Not now", from the checklist.
    private var consentAsked = false
    private var consentDialog: AlertDialog? = null

    /**
     * Redraws the parts of the screen that can change on their own. The interval is adaptive: a ride in progress or a
     * simulator run needs a new picture every second, while an idle setup screen does not. NavBridge can sit open for
     * a whole ride, so ticking once a second forever is a battery cost for a screen nobody is reading.
     */
    private val tick = object : Runnable {
        override fun run() {
            render()
            main.postDelayed(this, if (isLive()) TICK_LIVE_MS else TICK_IDLE_MS)
        }
    }

    /** Something on this screen is moving by itself and worth a redraw every second. */
    private fun isLive(): Boolean =
        NavSession.active || NavSession.polling || Simulator.running || CiqBridge.state == CiqBridge.State.STARTING

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.root)) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.updatePadding(left = bars.left, top = bars.top, right = bars.right, bottom = bars.bottom)
            insets
        }

        // Four tabs, one job each. Every card keeps the id and the wiring it had on the single page.
        val pages = listOf(R.id.tab_ride, R.id.tab_watch, R.id.tab_setup, R.id.tab_you)
        bottomNav = findViewById(R.id.bottom_nav)
        findViewById<View>(R.id.card_ride_check).setOnClickListener { bottomNav.selectedItemId = R.id.tab_item_setup }
        findViewById<View>(R.id.ride_trial_unlock).setOnClickListener { StoreLinks.openStore(this) }
        rideCheckIcon = findViewById(R.id.ride_check_icon)
        rideCheckTitle = findViewById(R.id.ride_check_title)
        rideCheckDetail = findViewById(R.id.ride_check_detail)
        rideTrial = findViewById(R.id.ride_trial)
        rideTrialText = findViewById(R.id.ride_trial_text)
        bottomNav.setOnItemSelectedListener { item ->
            val target = when (item.itemId) {
                R.id.tab_item_watch -> R.id.tab_watch
                R.id.tab_item_setup -> R.id.tab_setup
                R.id.tab_item_you -> R.id.tab_you
                else -> R.id.tab_ride
            }
            pages.forEach { findViewById<View>(it).isVisible = it == target }
            true
        }

        sessionStatus = findViewById(R.id.session_status)
        sessionDetail = findViewById(R.id.session_detail)
        simulate = findViewById(R.id.simulate)
        watchStatus = findViewById(R.id.watch_status)
        routeStatus = findViewById(R.id.route_status)
        keyLayout = findViewById(R.id.key_layout)
        keyInput = findViewById(R.id.key_input)
        keySave = findViewById(R.id.key_save)
        keyHelp = findViewById(R.id.key_help)
        keyCancel = findViewById(R.id.key_cancel)
        keySavedRow = findViewById(R.id.key_saved)
        keyEditor = findViewById(R.id.key_editor)
        keySavedIcon = findViewById(R.id.key_saved_icon)
        keySavedTitle = findViewById(R.id.key_saved_title)
        keySavedDetail = findViewById(R.id.key_saved_detail)
        cardTrial = findViewById(R.id.card_trial)
        trialTitle = findViewById(R.id.trial_title)
        trialStatus = findViewById(R.id.trial_status)
        trialDetail = findViewById(R.id.trial_detail)
        trialUnlock = findViewById(R.id.trial_unlock)
        setupStatus = findViewById(R.id.setup_status)
        lastNotification = findViewById(R.id.last_notification)
        cardLastNotification = findViewById(R.id.card_last_notification)
        cardLog = findViewById(R.id.card_log)
        privacyStatus = findViewById(R.id.privacy_status)
        privacyButton = findViewById(R.id.privacy_button)
        log = findViewById(R.id.log)

        findViewById<View>(R.id.app_title).setOnClickListener {
            val now = SystemClock.uptimeMillis()
            if (now - lastTitleClick > 3500) titleClicks = 0
            lastTitleClick = now
            titleClicks++
            val admin = Prefs.isAdmin(this)
            if (titleClicks in 3..6) {
                toast("${7 - titleClicks} taps to ${if (admin) "exit" else "enter"} admin mode")
            } else if (titleClicks >= 7) {
                titleClicks = 0
                val newAdmin = !admin
                Prefs.setAdmin(this, newAdmin)
                toast(if (newAdmin) "Admin mode enabled: developer logs unlocked" else "Admin mode disabled")
                render()
            }
        }

        findViewById<View>(R.id.exit_admin).setOnClickListener {
            Prefs.setAdmin(this, false)
            toast("Admin mode disabled")
            render()
        }

        keyHelp.setOnClickListener { showApiKeyDialog() }
        findViewById<View>(R.id.key_test).setOnClickListener { showApiKeyDialog() }
        findViewById<View>(R.id.key_change).setOnClickListener {
            editingKey = true
            keyInput.setText(Prefs.mapsKey(this))
            keyInput.setSelection(keyInput.text?.length ?: 0)
            render()
            keyInput.requestFocus()
        }
        keyCancel.setOnClickListener {
            editingKey = false
            keyInput.text = null
            render()
        }
        findViewById<View>(R.id.battery_help).setOnClickListener { openAppDetails(garminConnect) }
        trialUnlock.setOnClickListener { StoreLinks.openStore(this) }
        findViewById<View>(R.id.trial_help).setOnClickListener { showUnlockHelp() }
        findViewById<View>(R.id.trial_paid).setOnClickListener { StoreLinks.support(this) }

        // Keeps the process alive with the screen off, so the user doesn't have to set a battery exemption.
        NavBridgeService.start(this)

        findViewById<TextView>(R.id.privacy_text).apply {
            text = Consent.text()
            Consent.linkify(this)
        }
        privacyButton.setOnClickListener { if (Prefs.consented(this)) confirmWithdraw() else askConsent() }

        simulate.setOnClickListener {
            if (Simulator.running) Simulator.stop() else Simulator.start()
            render()
        }
        findViewById<View>(R.id.open_watch).setOnClickListener {
            if (CiqBridge.connectedWatch() == null) toast("No watch connected to Garmin Connect") else NavSession.retryOpen()
        }
        findViewById<View>(R.id.refresh_watch).setOnClickListener {
            CiqBridge.refresh()
            render()
        }
        findViewById<View>(R.id.pair_watch).setOnClickListener {
            NavServer.pairing.forget()
            toast("Now open NavMap on the watch")
            render()
        }
        findViewById<View>(R.id.copy_log).setOnClickListener {
            val clip = ClipData.newPlainText("NavBridge log", DebugLog.lines().joinToString("\n"))
            getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
            toast("Log copied")
        }
        setUpModes()
        keySave.setOnClickListener {
            // Keep what they typed when it is rejected: clearing it would hide the mistake instead of showing it.
            editingKey = false
            if (saveKey(keyInput.text?.toString().orEmpty())) {
                keyInput.text = null
            } else {
                editingKey = true
                render()
            }
        }

        val steps = findViewById<LinearLayout>(R.id.steps)
        consent = Step(
            steps,
            "Google Maps terms and your location",
            "Read and agree first. Until then NavMap shows no map or turns.",
            "Read",
        ) { askConsent() }
        access = Step(steps, "Notification access", "Lets NavBridge read Google Maps' turn-by-turn notification.") { openListenerSettings() }
        restricted = Step(
            steps,
            "Switch greyed out?",
            "Android blocks this for apps installed from a file. Open App info, tap ⋮ (top right), choose " +
                "“Allow restricted settings”, then turn on notification access again.",
            "App info",
        ) { openAppDetails(packageName) }
        notifications = Step(steps, "Notifications", "For the trial reminder and when the watch needs a button press.") {
            if (Build.VERSION.SDK_INT >= 33) askPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        keyStep = Step(
            steps,
            "Google Maps key",
            "Optional. Adds the map picture and the route line to your watch; turns work without it.",
            "Add",
        ) { showApiKeyDialog() }

        val ecoSwitch = findViewById<com.google.android.material.materialswitch.MaterialSwitch>(R.id.eco_mode_switch)
        ecoSwitch.isChecked = Prefs.ecoMode(this)
        ecoSwitch.setOnCheckedChangeListener { _, isChecked ->
            Prefs.setEcoMode(this, isChecked)
            render()
        }
    }

    override fun onResume() {
        super.onResume()
        // A NavMap that has never paired can pair now: the user has NavBridge open.
        NavServer.pairing.openWindow()
        CiqBridge.refresh()
        main.post(tick)
        TrialState.check(this)
        if (!Prefs.consented(this) && !consentAsked) askConsent()
        findViewById<View>(R.id.root).post { checkClipboardForKey() }
    }

    private fun getClipboardText(): String? = try {
        val clipboard = getSystemService(ClipboardManager::class.java)
        if (clipboard?.hasPrimaryClip() == true) {
            clipboard.primaryClip?.getItemAt(0)?.text?.toString()?.trim()
        } else {
            null
        }
    } catch (e: Exception) {
        null
    }

    private fun checkClipboardForKey() {
        if (keyDialogOpen || Prefs.mapsKey(this).isNotEmpty() || isFinishing) return
        val clip = getClipboardText() ?: return
        if (Prefs.looksLikeMapsKey(clip)) {
            MaterialAlertDialogBuilder(this)
                .setTitle("Google Maps Key Detected!")
                .setMessage("Found API key from clipboard:\n\n…${clip.takeLast(6)}\n\nSave this key for NavMap?")
                .setPositiveButton("Save Key") { _, _ ->
                    Prefs.setMapsKey(this, clip)
                    MapIssue.clear()
                    toast("Google Maps key saved. Tap HD maps & test to check it.")
                    render()
                }
                .setNegativeButton("Not Now", null)
                .show()
        }
    }

    private fun askConsent() {
        consentAsked = true
        if (consentDialog?.isShowing == true) return
        consentDialog = Consent.ask(this) { render() }
    }

    private fun confirmWithdraw() {
        MaterialAlertDialogBuilder(this)
            .setTitle("Withdraw your consent?")
            .setMessage("NavBridge forgets your location, and NavMap shows no map or turns until you agree again.")
            .setPositiveButton("Withdraw") { _, _ ->
                Consent.withdraw(this)
                render()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    override fun onPause() {
        super.onPause()
        main.removeCallbacks(tick)
    }

    private fun setUpModes() {
        val group = findViewById<ChipGroup>(R.id.modes)
        val ids = mapOf(
            TravelMode.AUTO to R.id.mode_auto,
            TravelMode.CAR to R.id.mode_car,
            TravelMode.MOTORBIKE to R.id.mode_motorbike,
            TravelMode.BICYCLE to R.id.mode_bicycle,
            TravelMode.WALK to R.id.mode_walk,
        )
        group.check(ids.getValue(Prefs.travelMode(this)))
        group.setOnCheckedStateChangeListener { _, checked ->
            val mode = ids.entries.firstOrNull { it.value == checked.firstOrNull() }?.key ?: return@setOnCheckedStateChangeListener
            Prefs.setTravelMode(this, mode)
        }
    }

    private fun showApiKeyDialog() {
        val view = layoutInflater.inflate(R.layout.dialog_api_key, null)
        val input = view.findViewById<TextInputEditText>(R.id.dialog_key_input)
        val status = view.findViewById<TextView>(R.id.dialog_status)
        val fix = view.findViewById<com.google.android.material.button.MaterialButton>(R.id.dialog_fix)
        val test = view.findViewById<com.google.android.material.button.MaterialButton>(R.id.dialog_test)
        val current = Prefs.mapsKey(this)
        val clip = getClipboardText()
        input.setText(if (current.isNotEmpty()) current else if (clip != null && Prefs.looksLikeMapsKey(clip)) clip else "")
        view.findViewById<View>(R.id.dialog_open_console).setOnClickListener {
            startSafely(Intent(Intent.ACTION_VIEW, Uri.parse(MapsKeyTest.startUrl())))
        }
        view.findViewById<View>(R.id.dialog_paste).setOnClickListener {
            val copied = getClipboardText()
            if (copied.isNullOrEmpty()) {
                toast("Clipboard is empty")
            } else {
                input.setText(copied)
                toast(if (Prefs.looksLikeMapsKey(copied)) "Key pasted" else "Pasted — check that it starts with AIza")
            }
        }
        var fixUrl: String? = null
        fix.setOnClickListener { fixUrl?.let { url -> startSafely(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } }
        test.setOnClickListener {
            val key = input.text?.toString().orEmpty().trim()
            if (!Prefs.looksLikeMapsKey(key)) {
                status.text = "Paste a Google Maps key first: it starts with AIza and is 39 characters."
                status.setTextColor(getColor(R.color.step_todo))
                return@setOnClickListener
            }
            Prefs.setMapsKey(this, key)
            render()
            status.text = "Testing the same two calls the watch and route line use…"
            status.setTextColor(getColor(R.color.step_optional))
            test.isEnabled = false
            MapsKeyTest.test(key) keyTest@{ result ->
                if (isFinishing) return@keyTest
                test.isEnabled = true
                status.text = buildString {
                    append(result.summary)
                    if (!result.warn.isNullOrEmpty()) append("\n\n").append(result.warn)
                }
                status.setTextColor(getColor(if (result.ok) R.color.step_done else R.color.step_todo))
                Prefs.setMapsKeyOk(this, result.ok)
                if (result.ok) MapIssue.clear()
                fixUrl = result.fixUrl
                fix.text = result.fixLabel
                fix.isVisible = result.fixUrl != null
                if (result.ok) toast("HD maps enabled")
                render()
            }
        }
        val dialog = MaterialAlertDialogBuilder(this)
            .setTitle("HD maps")
            .setView(view)
            .setPositiveButton(R.string.save_key, null)
            .setNegativeButton("Close", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(android.content.DialogInterface.BUTTON_POSITIVE).setOnClickListener {
                if (saveKey(input.text?.toString().orEmpty())) dialog.dismiss()
            }
        }
        keyDialogOpen = true
        dialog.setOnDismissListener { keyDialogOpen = false }
        dialog.show()
    }

    /** Saves a key, returning false when it isn't one. An empty value removes the key. */
    private fun saveKey(raw: String): Boolean {
        val key = raw.trim()
        if (key.isEmpty()) {
            Prefs.setMapsKey(this, "")
            toast("Key removed. Turns still work.")
            render()
            return true
        }
        if (!Prefs.looksLikeMapsKey(key)) {
            toast("That isn't a Google Maps key: they start with AIza and are 39 characters long")
            return false
        }
        Prefs.setMapsKey(this, key)
        editingKey = false
        toast("Key saved. Tap Test to make sure Google accepts it.")
        render()
        return true
    }

    private fun showUnlockHelp() {
        MaterialAlertDialogBuilder(this)
            .setTitle("Unlock NavMap")
            .setMessage(
                "1. Open the Connect IQ Store and sign in with your Garmin account.\n" +
                    "2. Open NavMap.\n" +
                    "3. Tap Unlock.\n" +
                    "4. Pay ₹199 / $1.99 once. There is no subscription.\n" +
                    "5. Reopen NavMap.\n\n" +
                    "If you don't see Unlock in the Connect IQ app, open the same page in Chrome. " +
                    "Your Garmin account is the same one your watch uses.",
            )
            .setPositiveButton("Open store") { _, _ -> StoreLinks.openStore(this) }
            .setNeutralButton("Open in browser") { _, _ -> StoreLinks.openStore(this, browser = true) }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun render() {
        val agreedAt = Prefs.consentedAt(this)
        val agreed = agreedAt > 0
        val on = if (agreed) DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(agreedAt)) else ""
        consent.set(agreed, "Agreed on $on")
        val key = Prefs.mapsKey(this)
        val hasKey = key.isNotEmpty()
        privacyStatus.text = if (agreed) "You agreed on $on." else "You haven’t agreed yet."
        privacyButton.text = if (agreed) "Withdraw consent" else "Agree"
        val accessOn = NotificationManagerCompat.getEnabledListenerPackages(this).contains(packageName)
        access.set(accessOn, if (accessOn) "On" else null)
        val notifyOn = Build.VERSION.SDK_INT < 33 ||
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        notifications.set(notifyOn)
        renderSetup(agreed, accessOn, notifyOn, hasKey)
        renderKey()
        renderTrial()

        val gcInstalled = isInstalled(garminConnect)
        renderSession()
        renderWatch(gcInstalled)
        renderRoute()
        renderLastNotification()
        val admin = Prefs.isAdmin(this)
        cardLastNotification.isVisible = admin
        cardLog.isVisible = admin
        if (admin) {
            log.text = DebugLog.lines().takeLast(80).reversed().joinToString("\n")
        }

        // Only when they actually change: render() runs on every tick, and writing custom keys once a second gave
        // Crashlytics thousands of no-op writes an hour for values that change once a session.
        val keys = Triple(admin, hasKey, Prefs.travelMode(this).name)
        if (keys != crashKeys) {
            crashKeys = keys
            try {
                val crashlytics = com.google.firebase.crashlytics.FirebaseCrashlytics.getInstance()
                crashlytics.setCustomKey("is_admin", admin)
                crashlytics.setCustomKey("has_maps_key", hasKey)
                crashlytics.setCustomKey("travel_mode", keys.third)
            } catch (_: Throwable) {
            }
        }
    }

    /** The setup card only shows what is still missing: permissions, not battery or location. */
    private fun renderSetup(agreed: Boolean, accessOn: Boolean, notifyOn: Boolean, hasKey: Boolean) {
        consent.view.isVisible = !agreed
        access.view.isVisible = !accessOn
        // Sideloaded apps get the restricted-settings detour; a Play install doesn't need it.
        restricted.view.isVisible = !accessOn && Build.VERSION.SDK_INT >= 33 && !isPlayInstalled()
        notifications.view.isVisible = !notifyOn
        keyStep.set(
            hasKey,
            when {
                !hasKey -> null
                MapIssue.rejectedKey -> getString(R.string.key_saved_rejected)
                Prefs.mapsKeyOk(this) -> getString(R.string.key_saved_working)
                else -> getString(R.string.key_saved_unverified)
            },
            optional = true,
        )
        val done = agreed && accessOn && notifyOn
        setupStatus.text = if (done) {
            "Setup complete — you're ready to ride."
        } else {
            "Finish these so NavBridge can keep running with the phone in your pocket."
        }
        setupStatus.setTextColor(getColor(if (done) R.color.step_done else R.color.step_todo))

        // The same answer, in the shape Ride needs: one line, one destination.
        val passed = (if (agreed) 1 else 0) + (if (accessOn) 1 else 0) + (if (notifyOn) 1 else 0) + (if (hasKey) 1 else 0)
        rideCheckTitle.text = if (done) "Ready to ride" else passed.toString() + " of 4 checks passed"
        rideCheckDetail.text = when {
            done && !hasKey -> "Add a Google Maps key for the map picture."
            done -> "Everything NavBridge needs is on."
            !agreed -> "Agree to the terms to start."
            !accessOn -> "Notification access is off, so no turns reach the watch."
            else -> "Notifications are off, so reminders and prompts are silent."
        }
        rideCheckIcon.setImageResource(if (done) R.drawable.ic_check_circle_24dp else R.drawable.ic_error_outline_24dp)
        rideCheckIcon.imageTintList = ColorStateList.valueOf(getColor(if (done) R.color.step_done else R.color.step_todo))
    }

    private fun renderTrial() {
        val unlocked = TrialState.unlocked(this)
        rideTrial.isVisible = !unlocked
        rideTrialText.text = when {
            !unlocked && TrialState.ended(this) -> "NavMap on the watch: trial ended."
            !unlocked && !TrialState.started(this) -> "NavMap on the watch: 7 days free, from your first ride."
            !unlocked -> "NavMap on the watch: " + daysText(TrialState.daysLeft(this)) + "."
            else -> ""
        }
        if (unlocked) {
            cardTrial.isVisible = false
            return
        }
        cardTrial.isVisible = true
        val days = TrialState.daysLeft(this)
        val ended = TrialState.ended(this)
        val started = TrialState.started(this)
        when {
            ended -> {
                trialTitle.text = "NavMap trial ended on the watch"
                trialStatus.text = "Unlock NavMap to keep using it"
                trialDetail.text = "NavBridge on this phone is free — NavMap, the watch app, is the part you buy. " +
                    "One payment unlocks it for good, with no subscription. Open the Connect IQ Store, tap Unlock, " +
                    "pay ₹199 / $1.99, then reopen NavMap."
            }
            !started -> {
                trialTitle.text = "NavMap on your watch"
                trialStatus.text = if (TrialState.known(this)) "7 days free — starts on your first navigation" else "7 days free"
                trialDetail.text = "NavBridge on this phone is free. The watch app's trial starts the first time " +
                    "Google Maps navigation reaches your watch, not during setup. After 7 days, one payment of " +
                    "₹199 / $1.99 unlocks it for good."
            }
            else -> {
                trialTitle.text = "NavMap trial · ${if (days == 1) "last day" else "$days days left"}"
                val end = DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(TrialState.endsAt(this) * 1000))
                trialStatus.text = if (days == 1) "Last day — ends $end" else "Ends $end"
                trialDetail.text = if (days <= 2) {
                    "Unlock once for ₹199 / $1.99 and keep NavMap for good. Your turns and map keep working after " +
                        "payment. NavBridge on this phone stays free."
                } else {
                    "Everything works during the trial. You can unlock any time; the price stays the same. " +
                        "NavBridge on this phone is free."
                }
            }
        }
        trialUnlock.isVisible = true   // a buyer can pay early, and the ended card needs it most
    }

    private fun daysText(days: Int) = if (days == 1) "last day" else days.toString() + " days left"

    /** Better than guessing from the package name: Play installs don't hide the notification-access switch. */
    private fun isPlayInstalled(): Boolean = try {
        if (Build.VERSION.SDK_INT >= 30) {
            packageManager.getInstallSourceInfo(packageName).installingPackageName == "com.android.vending"
        } else {
            true
        }
    } catch (e: Exception) {
        false
    }

    private fun renderSession() {
        sessionStatus.text = NavSession.status
        val latest = NavSession.latest
        sessionDetail.text = when {
            NavSession.active && latest != null -> buildString {
                append(if (latest.kind == NavKind.NAVIGATING) "Next: " else "")
                latest.distance?.let { append(it.text).append(" · ") }
                append(latest.instruction)
                if (latest.trip.isNotEmpty()) append("\n").append(latest.trip)
                append("\nUpdates fetched by the watch: ").append(NavSession.polls)
                append("\nMessages delivered to the watch: ").append(NavSession.sent)
            }
            NavSession.active -> "Navigation ending"
            else -> "Start navigation in Google Maps and your watch asks to open NavMap. " +
                "Or press Simulate to try it at home."
        }
        simulate.setText(if (Simulator.running) R.string.stop_simulation else R.string.simulate)
    }

    private fun renderWatch(gcInstalled: Boolean) {
        watchStatus.text = buildString {
            append(
                when (CiqBridge.state) {
                    CiqBridge.State.READY -> "Garmin Connect: connected"
                    CiqBridge.State.STARTING -> "Garmin Connect: connecting…"
                    CiqBridge.State.NO_GARMIN_CONNECT ->
                        if (gcInstalled) "Garmin Connect: not answering. Open it once and sign in." else "Garmin Connect isn't installed"
                    CiqBridge.State.UPDATE_GARMIN_CONNECT -> "Garmin Connect needs an update"
                    CiqBridge.State.ERROR -> "Garmin Connect: error, retrying"
                },
            )
            for (device in CiqBridge.devices) {
                append("\n").append(device.friendlyName).append(": ")
                append(CiqBridge.status(device).name.lowercase().replace('_', ' '))
                if (CiqBridge.installed.containsKey(device.deviceIdentifier)) {
                    val version = CiqBridge.installed[device.deviceIdentifier]
                    append(if (version == null) " · NavMap not installed" else " · NavMap v$version installed")
                }
            }
            if (CiqBridge.state == CiqBridge.State.READY && CiqBridge.devices.isEmpty()) append("\nNo watch paired in Garmin Connect")
            append("\n").append(NavServer.status)
            if (NavSession.polling || NavSession.appOpen) append("\nNavMap is open")
        }
        findViewById<View>(R.id.battery_help).isVisible = gcInstalled
    }

    /**
     * The key block shows either the saved summary or the editor, never an empty field next to a toast.
     * The summary names the key and says whether Google has actually accepted it.
     */
    private fun renderKey() {
        val key = Prefs.mapsKey(this)
        val hasKey = key.isNotEmpty()
        val showEditor = editingKey || !hasKey
        keyEditor.isVisible = showEditor
        keySavedRow.isVisible = !showEditor
        keyCancel.isVisible = hasKey
        keySave.text = getString(if (hasKey) R.string.update_key else R.string.save_key)
        keyLayout.hint = getString(R.string.maps_key_hint)
        if (showEditor) return
        val rejected = MapIssue.rejectedKey
        val status = when {
            rejected -> getString(R.string.key_saved_rejected)
            Prefs.mapsKeyOk(this) -> getString(R.string.key_saved_working)
            else -> getString(R.string.key_saved_unverified)
        }
        keySavedTitle.text = getString(if (rejected) R.string.key_saved_rejected else R.string.key_saved_title)
        keySavedDetail.text = "…${key.takeLast(4)} · $status"
        keySavedIcon.setImageResource(if (rejected) R.drawable.ic_error_outline_24dp else R.drawable.ic_check_circle_24dp)
        keySavedIcon.imageTintList = ColorStateList.valueOf(getColor(if (rejected) R.color.step_todo else R.color.step_done))
    }

    private fun renderRoute() {
        val key = Prefs.mapsKey(this)
        val admin = Prefs.isAdmin(this)
        val eco = Prefs.ecoMode(this)
        keyHelp.text = if (MapIssue.rejectedKey) "Fix map key" else getString(R.string.hd_maps_help)
        routeStatus.text = when {
            !Prefs.consented(this) -> "No map, turns or route line on the watch until you agree, under Privacy and terms."
            eco -> "Battery Saver active: turn arrows & route polyline only. Map picture downloads disabled to save phone battery & data."
            MapIssue.rejectedKey ->
                "Google rejected your map key on the watch. Tap “Fix map key” and run Test key. Turns still work."
            MapIssue.code != null ->
                "Map pictures aren't loading (error ${MapIssue.code}). Turns still work; tap “HD maps & test” to check the key."
            key.isEmpty() -> "Turns work now. Add HD maps below for the full Google map on your watch — about 2 minutes."
            !Prefs.mapsKeyOk(this) -> "HD maps not tested yet."
            NavSession.routeSummary.isNotEmpty() -> {
                if (!admin && NavSession.routeSummary.startsWith("Route unavailable")) {
                    "Route line unavailable right now. Turns still work on your watch."
                } else {
                    NavSession.routeSummary
                }
            }
            NavSession.destination != null -> "Destination: ${NavSession.destination?.name ?: "shared place"}"
            else -> "HD maps ready"
        }
    }

    private fun renderLastNotification() {
        val raw = NavListenerService.lastRaw
        lastNotification.text = if (raw == null) {
            "None yet"
        } else {
            val parsed = NavListenerService.lastParsed
            "title:   ${raw.title}\ntext:    ${raw.text}\nsubText: ${raw.subText}\ncategory: ${raw.category}, ongoing: ${raw.ongoing}\n" +
                if (parsed == null) {
                    "→ not a turn-by-turn notification"
                } else {
                    "→ ${parsed.kind}: ${parsed.distance?.let { "${it.meters} m, " } ?: ""}${parsed.instruction} | ${parsed.trip}"
                }
        }
    }

    private fun openListenerSettings() {
        val component = ComponentName(this, NavListenerService::class.java).flattenToString()
        val detail = if (Build.VERSION.SDK_INT >= 30) {
            Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, component)
        } else {
            null
        }
        if (detail == null || !startSafely(detail)) startSafely(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
    }

    private fun openAppDetails(pkg: String) {
        startSafely(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", pkg, null)))
    }

    private fun startSafely(intent: Intent): Boolean = try {
        startActivity(intent)
        true
    } catch (e: Exception) {
        toast("Couldn't open settings")
        false
    }

    private fun isInstalled(pkg: String): Boolean = try {
        packageManager.getPackageInfo(pkg, 0)
        true
    } catch (e: PackageManager.NameNotFoundException) {
        false
    }

    private fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

    /** One line of the setup checklist. */
    private inner class Step(parent: LinearLayout, title: String, private val detail: String, action: String = "Allow", onClick: () -> Unit) {
        val view: View = layoutInflater.inflate(R.layout.item_step, parent, false).also { parent.addView(it) }
        private val icon: ImageView = view.findViewById(R.id.step_icon)
        private val detailView: TextView = view.findViewById(R.id.step_detail)
        private val button: MaterialButton = view.findViewById(R.id.step_button)

        init {
            view.findViewById<TextView>(R.id.step_title).text = title
            detailView.text = detail
            button.text = action
            button.setOnClickListener { onClick() }
        }

        fun set(done: Boolean, doneDetail: String? = null, optional: Boolean = false) {
            val (drawableRes, colorRes) = when {
                done -> R.drawable.ic_check_circle_24dp to R.color.step_done
                optional -> R.drawable.ic_circle_outline_24dp to R.color.step_optional
                else -> R.drawable.ic_error_outline_24dp to R.color.step_todo
            }
            icon.setImageResource(drawableRes)
            icon.imageTintList = ColorStateList.valueOf(getColor(colorRes))
            detailView.text = if (done && doneDetail != null) doneDetail else detail
            button.isVisible = !done
        }
    }
}
