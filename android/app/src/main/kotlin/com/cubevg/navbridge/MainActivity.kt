package com.cubevg.navbridge

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.View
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
import com.cubevg.navmap.core.AccessDetour
import com.cubevg.navmap.core.NavKind
import com.cubevg.navmap.core.Readiness
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.textfield.TextInputEditText
import java.text.DateFormat
import java.util.Date

/**
 * The app's one screen. Each second it reads what NavBridge knows into a [UiState], which [MainScreen] draws, and
 * it carries out the [Action]s the screen sends back.
 */
class MainActivity : AppCompatActivity() {
    private val main = Handler(Looper.getMainLooper())
    private val garminConnect = "com.garmin.android.apps.connectmobile"

    /** How often [tick] redraws: every second while a ride, a demo or a connection is live, else slower. */
    private val TICK_LIVE_MS = 1_000L
    private val TICK_IDLE_MS = 5_000L

    private lateinit var screen: MainScreen

    private var titleClicks = 0
    private var lastTitleClick = 0L
    private var consentDialog: AlertDialog? = null

    /** The first-run step on screen, or null. Kept across a rotation. */
    private var firstRun: Int? = null

    // Android stops showing the question after two refusals, and then the answer comes back at once: the only way
    // left is the app's notification settings.
    private var askedNotificationsAt = 0L
    private val askPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted && SystemClock.elapsedRealtime() - askedNotificationsAt < 400) openNotificationSettings()
        render()
    }

    /**
     * Redraws the parts of the screen that can change on their own. A ride or a demo needs a new picture every
     * second; an idle screen does not, and NavBridge can sit open for a whole ride.
     */
    private val tick = object : Runnable {
        override fun run() {
            render()
            main.postDelayed(this, if (isLive()) TICK_LIVE_MS else TICK_IDLE_MS)
        }
    }

    private fun isLive(): Boolean =
        NavSession.active || NavSession.polling || Simulator.running || CiqBridge.state == CiqBridge.State.STARTING ||
            firstRun != null || SystemClock.elapsedRealtime() - NavBridgeApp.startedAt < Readiness.ACCESS_SETTLE_MS + 2_000

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        val root = findViewById<View>(R.id.root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.updatePadding(left = bars.left, top = bars.top, right = bars.right, bottom = bars.bottom)
            insets
        }
        screen = MainScreen(
            root,
            ::onAction,
            onTravelMode = { Prefs.setTravelMode(this, it) },
            onEco = {
                Prefs.setEcoMode(this, it)
                render()
            },
        )
        // Someone who agreed before first run existed has no use for it.
        if (Prefs.consented(this)) Prefs.setOnboarded(this)
        firstRun = savedInstanceState?.getInt(FIRST_RUN, -1)?.takeIf { it >= 0 } ?: if (Prefs.onboarded(this)) null else 0
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putInt(FIRST_RUN, firstRun ?: -1)
    }

    override fun onResume() {
        super.onResume()
        // Access is on: if it is ever turned off, the detour starts again from the first try.
        val granted = NotificationManagerCompat.getEnabledListenerPackages(this).contains(packageName)
        if (granted && Prefs.accessOpened(this) != AccessDetour.Opened.NOTHING) Prefs.setAccessOpened(this, AccessDetour.Opened.NOTHING)
        // A NavMap that has never paired can pair now: the user has NavBridge open.
        NavServer.pairing.openWindow()
        CiqBridge.refresh()
        main.post(tick)
        TrialState.check(this)
    }

    override fun onPause() {
        super.onPause()
        main.removeCallbacks(tick)
    }

    // ---- What the screen shows ----

    private fun render() {
        screen.render(state())
    }

    private fun state(): UiState {
        val agreedAt = Prefs.consentedAt(this)
        val accessGranted = NotificationManagerCompat.getEnabledListenerPackages(this).contains(packageName)
        val access = Readiness.access(accessGranted, NavListenerService.connected, SystemClock.elapsedRealtime() - NavBridgeApp.startedAt)
        val garmin = when (CiqBridge.state) {
            CiqBridge.State.READY -> Readiness.Garmin.READY
            CiqBridge.State.STARTING -> Readiness.Garmin.CHECKING
            CiqBridge.State.UPDATE_GARMIN_CONNECT -> Readiness.Garmin.NEEDS_UPDATE
            CiqBridge.State.NO_GARMIN_CONNECT, CiqBridge.State.ERROR ->
                if (isInstalled(garminConnect)) Readiness.Garmin.NOT_ANSWERING else Readiness.Garmin.MISSING
        }
        val connected = CiqBridge.connectedWatch()
        val device = connected ?: CiqBridge.devices.firstOrNull()
        val id = device?.deviceIdentifier
        val navMapKnown = id != null && CiqBridge.installed.containsKey(id)
        val navMapVersion = id?.let { CiqBridge.installed[it] }
        val navMapOpen = NavSession.polling || NavSession.appOpen
        val watch = UiState.Watch(
            garmin = garmin,
            name = device?.friendlyName?.takeIf { it.isNotBlank() },
            known = CiqBridge.devices.size,
            connected = connected != null,
            navMapInstalled = if (navMapKnown) navMapVersion != null else null,
            navMapVersion = navMapVersion?.toString(),
            navMapOpen = navMapOpen,
            navMapRefused = NavServer.refusedLately,
            details = watchDetails(),
        )
        val readiness = Readiness.of(
            Readiness.Checks(
                riding = NavSession.active,
                agreed = agreedAt > 0,
                access = access,
                garmin = garmin,
                watchesKnown = watch.known,
                watchConnected = watch.connected,
                navMapInstalled = watch.navMapInstalled,
                navMapRefused = watch.navMapRefused,
                navMapHeard = navMapOpen,
            ),
        )
        val latest = NavSession.latest
        val key = Prefs.mapsKey(this)
        val admin = Prefs.isAdmin(this)
        return UiState(
            readiness = readiness,
            ride = UiState.Ride(
                status = NavSession.status,
                distance = latest?.distance?.text,
                instruction = latest?.instruction?.takeIf { it.isNotEmpty() },
                trip = latest?.trip?.takeIf { it.isNotEmpty() },
                watchShowing = NavSession.watchShowing,
                demo = Simulator.running,
            ),
            setup = UiState.Setup(
                agreedOn = if (agreedAt > 0) DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(agreedAt)) else null,
                access = access,
                // Android 13+ restricts the switch for an app installed from a file, not for a Play install.
                accessDetour = AccessDetour.of(Build.VERSION.SDK_INT >= 33 && StoreLinks.canSell(this), accessGranted, Prefs.accessOpened(this)),
                notificationsOn = notificationsOn(),
                key = when {
                    key.isEmpty() -> UiState.Key.NONE
                    MapIssue.rejectedKey -> UiState.Key.REJECTED
                    Prefs.mapsKeyOk(this) -> UiState.Key.WORKING
                    else -> UiState.Key.UNTESTED
                },
            ),
            watch = watch,
            trial = when {
                TrialState.unlocked(this) -> UiState.Trial.Unlocked
                TrialState.ended(this) -> UiState.Trial.Ended
                TrialState.started(this) -> UiState.Trial.Active(
                    TrialState.daysLeft(this),
                    DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(TrialState.endsAt(this) * 1000)),
                )
                else -> UiState.Trial.NotStarted
            },
            canBuy = StoreLinks.canSell(this),
            travelMode = Prefs.travelMode(this),
            eco = Prefs.ecoMode(this),
            version = BuildConfig.VERSION_NAME,
            admin = if (admin) UiState.Admin(lastNotification(), DebugLog.lines().takeLast(80).reversed().joinToString("\n")) else null,
            firstRun = firstRun,
        )
    }

    private fun notificationsOn() = Build.VERSION.SDK_INT < 33 ||
        checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    /** The technical lines behind the Watch tab's three rows, for support. */
    private fun watchDetails() = buildString {
        append("Garmin Connect: ").append(CiqBridge.state.name.lowercase().replace('_', ' '))
        for (device in CiqBridge.devices) {
            append("\n").append(device.friendlyName).append(": ")
            append(CiqBridge.status(device).name.lowercase().replace('_', ' '))
            if (CiqBridge.installed.containsKey(device.deviceIdentifier)) {
                val version = CiqBridge.installed[device.deviceIdentifier]
                append(if (version == null) ", NavMap not installed" else ", NavMap v$version")
            }
        }
        append("\n").append(NavServer.status)
        if (NavSession.active) {
            append("\nUpdates fetched by the watch: ").append(NavSession.polls)
            append("\nMessages delivered to the watch: ").append(NavSession.sent)
        }
        if (NavSession.routeSummary.isNotEmpty()) append("\n").append(NavSession.routeSummary)
        MapIssue.code?.let { append("\nMap picture error on the watch: ").append(it) }
    }

    // ---- What a tap does ----

    private fun onAction(action: Action) {
        when (action) {
            Action.AGREE -> askConsent()
            Action.OPEN_ACCESS -> openListenerSettings()
            Action.APP_INFO -> {
                Prefs.setAccessOpened(this, AccessDetour.Opened.APP_INFO)
                openAppDetails(packageName)
            }
            Action.INSTALL_GARMIN -> openStorePage(garminConnect)
            Action.OPEN_GARMIN -> packageManager.getLaunchIntentForPackage(garminConnect)?.let(::startSafely) ?: openStorePage(garminConnect)
            Action.REFRESH_WATCH -> CiqBridge.refresh()
            Action.GET_NAVMAP -> StoreLinks.openStore(this)
            Action.PAIR_AGAIN -> {
                NavServer.pairAgain()
                toast(R.string.pair_again_done)
            }
            Action.DEMO -> if (Simulator.running) Simulator.stop() else Simulator.start()
            Action.OPEN_ON_WATCH -> NavSession.retryOpen()
            Action.ALLOW_NOTIFICATIONS -> allowNotifications()
            Action.EDIT_KEY -> showApiKeyDialog()
            Action.UNLOCK -> StoreLinks.openStore(this)
            Action.UNLOCK_HELP -> showUnlockHelp()
            Action.ALREADY_PAID, Action.HELP -> StoreLinks.support(this, paid = action == Action.ALREADY_PAID)
            Action.WITHDRAW -> confirmWithdraw()
            Action.READ_TERMS -> Consent.show(this)
            Action.PRIVACY_POLICY -> startSafely(Intent(Intent.ACTION_VIEW, Uri.parse(StoreLinks.PRIVACY_URL)))
            Action.BATTERY_HELP -> openAppDetails(garminConnect)
            Action.COPY_LOG -> {
                val clip = ClipData.newPlainText("NavBridge log", DebugLog.lines().joinToString("\n"))
                getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
                toast(R.string.log_copied)
            }
            Action.EXIT_ADMIN -> setAdmin(false)
            Action.TITLE_TAP -> onTitleTap()
            Action.FIRST_RUN_PRIMARY -> firstRunPrimary()
            Action.FIRST_RUN_SECONDARY -> firstRunSecondary()
        }
        render()
    }

    // First run: agree, turn on notification access, try it. Leaving at any step is allowed; Ride then says what
    // is still to fix.
    private fun firstRunPrimary() {
        when (firstRun) {
            0 -> {
                Consent.agree(this)
                firstRun = 1
            }
            1 -> {
                val setup = state().setup
                when {
                    setup.access == Readiness.Access.ON -> firstRun = 2
                    setup.accessDetour == AccessDetour.UNLOCK -> onAction(Action.APP_INFO)
                    else -> openListenerSettings()
                }
            }
            else -> {
                endFirstRun()
                Simulator.start()
            }
        }
    }

    private fun firstRunSecondary() {
        when (firstRun) {
            0 -> endFirstRun()
            1 -> firstRun = 2
            else -> endFirstRun()
        }
    }

    private fun endFirstRun() {
        firstRun = null
        Prefs.setOnboarded(this)
    }

    private fun allowNotifications() {
        if (Build.VERSION.SDK_INT < 33) return
        askedNotificationsAt = SystemClock.elapsedRealtime()
        askPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    private fun openNotificationSettings() {
        startSafely(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
    }

    private fun openStorePage(pkg: String) {
        val market = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$pkg"))
        if (market.resolveActivity(packageManager) != null) {
            startSafely(market)
        } else {
            startSafely(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$pkg")))
        }
    }

    private fun onTitleTap() {
        val now = SystemClock.uptimeMillis()
        if (now - lastTitleClick > 3500) titleClicks = 0
        lastTitleClick = now
        titleClicks++
        if (titleClicks in 3..6) {
            toast(getString(R.string.admin_taps, 7 - titleClicks))
        } else if (titleClicks >= 7) {
            titleClicks = 0
            setAdmin(!Prefs.isAdmin(this))
        }
    }

    private fun setAdmin(on: Boolean) {
        Prefs.setAdmin(this, on)
        toast(if (on) R.string.admin_on else R.string.admin_off)
    }

    private fun askConsent() {
        if (consentDialog?.isShowing == true) return
        consentDialog = Consent.ask(this) { render() }
    }

    private fun confirmWithdraw() {
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.withdraw_title)
            .setMessage(R.string.withdraw_body)
            .setPositiveButton(R.string.withdraw) { _, _ ->
                Consent.withdraw(this)
                render()
            }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }

    private fun getClipboardText(): String? = try {
        val clipboard = getSystemService(ClipboardManager::class.java)
        if (clipboard?.hasPrimaryClip() == true) clipboard.primaryClip?.getItemAt(0)?.text?.toString()?.trim() else null
    } catch (e: Exception) {
        null
    }

    private fun showApiKeyDialog() {
        val view = layoutInflater.inflate(R.layout.dialog_api_key, null)
        val input = view.findViewById<TextInputEditText>(R.id.dialog_key_input)
        val status = view.findViewById<TextView>(R.id.dialog_status)
        val fix = view.findViewById<com.google.android.material.button.MaterialButton>(R.id.dialog_fix)
        val test = view.findViewById<com.google.android.material.button.MaterialButton>(R.id.dialog_test)
        // The clipboard is read only when Paste is tapped: Android tells the user about every read.
        input.setText(Prefs.mapsKey(this))
        view.findViewById<View>(R.id.dialog_open_console).setOnClickListener {
            startSafely(Intent(Intent.ACTION_VIEW, Uri.parse(MapsKeyTest.startUrl())))
        }
        view.findViewById<View>(R.id.dialog_paste).setOnClickListener {
            val copied = getClipboardText()
            if (copied.isNullOrEmpty()) {
                toast(R.string.clipboard_empty)
            } else {
                input.setText(copied)
                toast(if (Prefs.looksLikeMapsKey(copied)) R.string.key_pasted else R.string.key_pasted_odd)
            }
        }
        var fixUrl: String? = null
        fix.setOnClickListener { fixUrl?.let { url -> startSafely(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } }
        test.setOnClickListener {
            val key = input.text?.toString().orEmpty().trim()
            if (!Prefs.looksLikeMapsKey(key)) {
                status.setText(R.string.key_need)
                status.setTextColor(getColor(R.color.step_todo))
                return@setOnClickListener
            }
            Prefs.setMapsKey(this, key)
            render()
            status.setText(R.string.key_testing)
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
                render()
            }
        }
        val dialog = MaterialAlertDialogBuilder(this)
            .setTitle(R.string.key_dialog_title)
            .setView(view)
            .setPositiveButton(R.string.save_key, null)
            .setNegativeButton(R.string.close, null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(android.content.DialogInterface.BUTTON_POSITIVE).setOnClickListener {
                if (saveKey(input.text?.toString().orEmpty())) dialog.dismiss()
            }
        }
        dialog.show()
    }

    /** Saves a key, returning false when it isn't one. An empty value removes the key. */
    private fun saveKey(raw: String): Boolean {
        val key = raw.trim()
        if (key.isEmpty()) {
            Prefs.setMapsKey(this, "")
            toast(R.string.key_removed)
            render()
            return true
        }
        if (!Prefs.looksLikeMapsKey(key)) {
            toast(R.string.key_not_a_key)
            return false
        }
        Prefs.setMapsKey(this, key)
        toast(R.string.key_saved)
        render()
        return true
    }

    private fun showUnlockHelp() {
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.unlock_help_title)
            .setMessage(getString(R.string.unlock_help_body, getString(R.string.price_once)))
            .setPositiveButton(R.string.open_store) { _, _ -> StoreLinks.openStore(this) }
            .setNeutralButton(R.string.open_in_browser) { _, _ -> StoreLinks.openStore(this, browser = true) }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }

    private fun lastNotification(): String {
        val raw = NavListenerService.lastRaw
        return if (raw == null) {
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
        Prefs.setAccessOpened(this, AccessDetour.Opened.ACCESS)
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
        toast(R.string.settings_failed)
        false
    }

    private fun isInstalled(pkg: String): Boolean = try {
        packageManager.getPackageInfo(pkg, 0)
        true
    } catch (e: PackageManager.NameNotFoundException) {
        false
    }

    private fun toast(text: Int) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

    private fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

    private companion object {
        const val FIRST_RUN = "first_run"
    }
}
