package com.cubevg.navbridge

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Bundle
import android.view.View
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.isVisible
import com.cubevg.navmap.core.AccessDetour
import com.cubevg.navmap.core.Readiness
import com.cubevg.navmap.core.Readiness.Blocker
import com.google.android.material.bottomnavigation.BottomNavigationView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLooper
import java.io.File

/**
 * Draws [MainScreen] from made-up [UiState]s, with the real layout, theme and fonts, and checks what each state
 * shows. Every state is also saved as a picture under build/screenshots, light and dark, which the Tests workflow
 * keeps: a change to a screen is looked at, not guessed.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = Application::class, qualifiers = "w360dp-h800dp-xhdpi")
class MainScreenTest {
    class Host : AppCompatActivity() {
        override fun onCreate(savedInstanceState: Bundle?) {
            setTheme(R.style.Theme_NavBridge)
            super.onCreate(savedInstanceState)
            setContentView(R.layout.activity_main)
        }
    }

    private val actions = mutableListOf<Action>()
    private lateinit var root: View
    private lateinit var screen: MainScreen

    private fun open() {
        root = Robolectric.buildActivity(Host::class.java).setup().get().findViewById(R.id.root)
        screen = MainScreen(root, { actions += it }, {}, {})
    }

    private val fineWatch = UiState.Watch(
        garmin = Readiness.Garmin.READY,
        name = "Forerunner 265",
        known = 1,
        connected = true,
        navMapInstalled = true,
        navMapVersion = "19",
        navMapOpen = false,
        navMapRefused = false,
        details = "Garmin Connect: ready\nForerunner 265: connected, NavMap v19\nAnswering NavMap on 127.0.0.1:18165",
    )

    private val ready = UiState(
        readiness = Readiness.Ready,
        ride = UiState.Ride("Waiting for Google Maps navigation", null, null, null, watchShowing = false, demo = false),
        setup = UiState.Setup("12 Dec 2026", Readiness.Access.ON, accessDetour = AccessDetour.NONE, notificationsOn = true, key = UiState.Key.WORKING),
        watch = fineWatch,
        trial = UiState.Trial.NotStarted,
        canBuy = true,
        travelMode = TravelMode.MOTORBIKE,
        eco = false,
        version = "0.20",
    )

    private val fresh = ready.copy(
        readiness = Readiness.Fix(Blocker.TERMS),
        setup = UiState.Setup(null, Readiness.Access.OFF, accessDetour = AccessDetour.FIRST_TRY, notificationsOn = false, key = UiState.Key.NONE),
        watch = fineWatch.copy(garmin = Readiness.Garmin.CHECKING, name = null, known = 0, connected = false, navMapInstalled = null, navMapVersion = null),
    )

    private val riding = ready.copy(
        readiness = Readiness.Riding,
        ride = UiState.Ride("Showing turns on Forerunner 265", "350 m", "Turn left onto MG Road", "Arrive 10:01 · 8.4 km", watchShowing = true, demo = false),
        watch = fineWatch.copy(navMapOpen = true),
        trial = UiState.Trial.Active(5, "19 Dec 2026"),
    )

    private fun shown(id: Int) = root.findViewById<View>(id).let { it.isVisible && (it.parent as? View)?.isShown != false && it.isShown }

    private fun textOf(id: Int) = root.findViewById<TextView>(id).text.toString()

    private fun tab(id: Int) {
        root.findViewById<BottomNavigationView>(R.id.bottom_nav).selectedItemId = id
    }

    private fun snap(name: String) {
        ShadowLooper.idleMainLooper()
        val w = View.MeasureSpec.makeMeasureSpec(root.width, View.MeasureSpec.EXACTLY)
        val h = View.MeasureSpec.makeMeasureSpec(root.height, View.MeasureSpec.EXACTLY)
        root.measure(w, h)
        root.layout(0, 0, root.width, root.height)
        val bitmap = Bitmap.createBitmap(root.width, root.height, Bitmap.Config.ARGB_8888)
        root.draw(Canvas(bitmap))
        val night = "notnight" !in RuntimeEnvironment.getQualifiers()
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name${if (night) "-dark" else ""}.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun everyScreen() {
        open()
        screen.render(fresh.copy(firstRun = 0)); snap("01-first-run-agree")
        screen.render(fresh.copy(firstRun = 1)); snap("02-first-run-access")
        screen.render(fresh.copy(firstRun = 1, setup = fresh.setup.copy(accessDetour = AccessDetour.UNLOCK))); snap("02-first-run-unlock")
        screen.render(fresh.copy(firstRun = 2)); snap("03-first-run-try")
        screen.render(fresh); snap("10-ride-fix-terms")
        screen.render(ready.copy(readiness = Readiness.Fix(Blocker.WATCH_AWAY), watch = fineWatch.copy(connected = false))); snap("11-ride-watch-away")
        screen.render(ready.copy(readiness = Readiness.Checking)); snap("12-ride-checking")
        screen.render(ready.copy(setup = ready.setup.copy(notificationsOn = false, key = UiState.Key.NONE))); snap("13-ride-ready")
        screen.render(riding); snap("14-ride-riding")
        screen.render(riding.copy(ride = riding.ride.copy(status = "Press the button on the watch to open NavMap", watchShowing = false, demo = true))); snap("15-ride-demo")
        tab(R.id.tab_item_watch)
        screen.render(ready); snap("20-watch-ok")
        screen.render(ready.copy(readiness = Readiness.Fix(Blocker.NAVMAP_MISSING), watch = fineWatch.copy(navMapInstalled = false, navMapVersion = null))); snap("21-watch-no-navmap")
        tab(R.id.tab_item_setup)
        screen.render(fresh); snap("30-setup-fresh")
        screen.render(ready.copy(setup = ready.setup.copy(key = UiState.Key.REJECTED))); snap("31-setup-done")
        tab(R.id.tab_item_you)
        screen.render(riding); snap("40-you-trial")
        screen.render(ready.copy(trial = UiState.Trial.Ended, canBuy = false)); snap("41-you-ended-play")
    }

    @Test
    fun everyScreenLight() = everyScreen()

    @Test
    @Config(qualifiers = "+night")
    fun everyScreenDark() = everyScreen()

    @Test
    fun somethingToFixShowsOneButtonAndNoDemo() {
        open()
        screen.render(fresh)
        assertEquals("One thing to fix.", textOf(R.id.ride_headline))
        assertEquals("Agree to the terms", textOf(R.id.fix_title))
        assertTrue(shown(R.id.card_fix))
        assertFalse(shown(R.id.card_ready))
        assertFalse(shown(R.id.card_riding))
        // Warnings wait until the blocker is gone.
        assertFalse(shown(R.id.note_notifications))
        root.findViewById<View>(R.id.fix_button).performClick()
        assertEquals(listOf(Action.AGREE), actions)
    }

    @Test
    fun eachBlockerLeadsToTheScreenThatFixesIt() {
        open()
        val expected = mapOf(
            Blocker.TERMS to Action.AGREE,
            Blocker.ACCESS_OFF to Action.OPEN_ACCESS,
            Blocker.ACCESS_STUCK to Action.OPEN_ACCESS,
            Blocker.GARMIN_MISSING to Action.INSTALL_GARMIN,
            Blocker.GARMIN_NOT_ANSWERING to Action.OPEN_GARMIN,
            Blocker.GARMIN_UPDATE to Action.INSTALL_GARMIN,
            Blocker.NO_WATCH to Action.OPEN_GARMIN,
            Blocker.WATCH_AWAY to Action.REFRESH_WATCH,
            Blocker.NAVMAP_MISSING to Action.GET_NAVMAP,
            Blocker.NAVMAP_NOT_PAIRED to Action.PAIR_AGAIN,
        )
        assertEquals(Blocker.entries.toSet(), expected.keys)
        for ((blocker, action) in expected) {
            actions.clear()
            screen.render(ready.copy(readiness = Readiness.Fix(blocker)))
            root.findViewById<View>(R.id.fix_button).performClick()
            assertEquals("$blocker", listOf(action), actions)
        }
    }

    @Test
    fun aRefusedSwitchIsFollowedByTheWayToUnlockIt() {
        open()
        val blocked = fresh.setup.copy(accessDetour = AccessDetour.UNLOCK)
        screen.render(fresh.copy(firstRun = 1, setup = blocked))
        assertEquals(root.context.getString(R.string.open_app_info), textOf(R.id.onb_primary))
        assertTrue(textOf(R.id.onb_body).contains("Allow restricted settings"))
        // Back from App info, the switch is next.
        screen.render(fresh.copy(firstRun = 1, setup = blocked.copy(accessDetour = AccessDetour.TRY_AGAIN)))
        assertEquals(root.context.getString(R.string.onb2_primary), textOf(R.id.onb_primary))
        // Ride opens App info, not the switch Android refuses.
        screen.render(ready.copy(readiness = Readiness.Fix(Blocker.ACCESS_OFF), setup = blocked))
        root.findViewById<View>(R.id.fix_button).performClick()
        assertEquals(listOf(Action.APP_INFO), actions)
        tab(R.id.tab_item_setup)
        assertTrue(shown(R.id.access_tip))
        // Before Android has refused anything, there is nothing to unlock.
        screen.render(fresh)
        assertFalse(shown(R.id.access_tip))
    }

    @Test
    fun readyOffersTheDemoAndKeepsWarningsSmall() {
        open()
        screen.render(ready.copy(setup = ready.setup.copy(notificationsOn = false)))
        assertEquals("Ready to ride.", textOf(R.id.ride_headline))
        assertTrue(shown(R.id.card_ready))
        assertFalse(shown(R.id.card_fix))
        assertTrue(shown(R.id.note_notifications))
        root.findViewById<View>(R.id.demo).performClick()
        assertEquals(listOf(Action.DEMO), actions)
    }

    @Test
    fun notKnownYetIsNeitherReadyNorAFault() {
        open()
        screen.render(ready.copy(readiness = Readiness.Checking))
        assertEquals("Checking…", textOf(R.id.ride_headline))
        assertFalse(shown(R.id.card_ready))
        assertFalse(shown(R.id.card_fix))
    }

    @Test
    fun ridingMirrorsTheWatchWithoutDebugCounters() {
        open()
        screen.render(riding)
        assertTrue(shown(R.id.card_riding))
        assertEquals("350 m", textOf(R.id.riding_distance))
        assertEquals("Turn left onto MG Road", textOf(R.id.riding_instruction))
        assertFalse(shown(R.id.riding_button))
        assertFalse(shown(R.id.demo))
    }

    @Test
    fun aDemoSaysItIsOneAndCanBeStopped() {
        open()
        screen.render(riding.copy(ride = riding.ride.copy(demo = true)))
        assertEquals("Demo ride.", textOf(R.id.ride_headline))
        root.findViewById<View>(R.id.riding_button).performClick()
        assertEquals(listOf(Action.DEMO), actions)
    }

    @Test
    fun aRideTheWatchIsNotShowingOffersToOpenNavMap() {
        open()
        screen.render(riding.copy(ride = riding.ride.copy(watchShowing = false)))
        root.findViewById<View>(R.id.riding_button).performClick()
        assertEquals(listOf(Action.OPEN_ON_WATCH), actions)
    }

    @Test
    fun setupCountsOnlyWhatIsNeeded() {
        open()
        screen.render(fresh)
        assertEquals("0 of 3 done", textOf(R.id.setup_progress))
        screen.render(ready.copy(setup = ready.setup.copy(notificationsOn = false, key = UiState.Key.NONE)))
        assertEquals("3 of 3 done", textOf(R.id.setup_progress))
        // On, but Android hasn't connected it: not done, whatever the Settings list says.
        screen.render(ready.copy(readiness = Readiness.Fix(Blocker.ACCESS_STUCK), setup = ready.setup.copy(access = Readiness.Access.STUCK)))
        assertEquals("2 of 3 done", textOf(R.id.setup_progress))
    }

    @Test
    fun nothingIsSoldInACopyFromGooglePlay() {
        open()
        tab(R.id.tab_item_you)
        screen.render(ready.copy(trial = UiState.Trial.Ended, canBuy = true))
        assertTrue(shown(R.id.trial_unlock))
        assertTrue(textOf(R.id.trial_buy).contains("₹199 / $1.99"))
        screen.render(ready.copy(trial = UiState.Trial.Ended, canBuy = false))
        assertFalse(shown(R.id.trial_unlock))
        assertFalse(shown(R.id.trial_buy))
        assertFalse(shown(R.id.trial_links))
    }

    @Test
    fun anUnlockedWatchIsNotAskedToPay() {
        open()
        tab(R.id.tab_item_you)
        screen.render(ready.copy(trial = UiState.Trial.Unlocked))
        assertEquals("NavMap is unlocked", textOf(R.id.trial_title))
        assertFalse(shown(R.id.trial_unlock))
    }

    @Test
    fun firstRunCoversTheTabsUntilItIsOver() {
        open()
        screen.render(fresh.copy(firstRun = 0))
        assertTrue(shown(R.id.onboarding))
        assertFalse(shown(R.id.bottom_nav))
        assertFalse(shown(R.id.tab_ride))
        root.findViewById<View>(R.id.onb_primary).performClick()
        root.findViewById<View>(R.id.onb_secondary).performClick()
        assertEquals(listOf(Action.FIRST_RUN_PRIMARY, Action.FIRST_RUN_SECONDARY), actions)
        screen.render(fresh)
        assertFalse(shown(R.id.onboarding))
        assertTrue(shown(R.id.tab_ride))
    }
}
