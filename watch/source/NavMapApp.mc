import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.Math;
import Toybox.Position;
import Toybox.System;
import Toybox.Time;
import Toybox.Timer;
import Toybox.WatchUi;

const VERSION = "2.6.4";   // on the screen while NavMap waits, so a photo of it says which one it is
const TRIAL_DAYS = 7;
const SECONDS_PER_DAY = 86400;
const TRIAL_START_KEY = "trial_start";

// Every "how long ago" and "not before" in NavMap goes by clock(), never by System.getTimer() itself: that one turns
// negative about 25 days after the watch was switched on, for 25 days. "Not before 0" then never came, so NavMap asked
// the phone nothing, loaded no map and didn't buzz. clock() starts with NavMap, well above 0: the times that start
// at 0 or below mean "long ago".
const CLOCK_FROM = 1000000;
var clockStart as Number = System.getTimer();

function clock() as Number {
    return clockAt(System.getTimer(), clockStart);
}

function clockAt(timer as Number, start as Number) as Number {
    return timer - start + CLOCK_FROM;   // right across the jump from the highest number to the lowest too
}

// NavMap does one thing: while Google Maps navigates on the phone, it shows the map with the next turn,
// and closes when the navigation ends. A plain watch app (no activity session): nothing is recorded,
// and leaving NavMap leaves the watch as it was.
class NavMapApp extends Application.AppBase {
    var model as NavModel;
    var link as NavLink;
    var exitRequested as Boolean = false;
    var closeWhy as String? = null;   // set as NavMap closes itself: "u" Exit chosen, "e" the navigation ended
    // The last map download error (HTTP or Connect IQ code), or null after a good picture. Sent to NavBridge so it
    // can explain a rejected Google Maps key on the phone instead of leaving "error 403" on the watch.
    var mapErr as Number? = null;
    // The badge text is drawn every frame; read storage at most once a minute instead.
    private var _trialLabel as String = "";
    private var _trialLabelAt as Number = -1000000;
    private var _drawAt as Number = -100000;   // clock() when the last frame was asked for
    private var _gpsAt as Number = -100000;    // and of the last GPS event
    private var _helloAt as Number = -100000;
    private var _hellos as Number = 0;
    private var _startedAt as Number = 0;
    private var _glance as Boolean = false;
    // The 1 s timer is the app's, not the view's: it goes on behind "Exit NavMap?", and so do the polls and buzzes.
    private var _timer as Timer.Timer? = null;
    private var _view as MapView? = null;
    private var _screenOn as Boolean = true;   // at the last tick
    private var _decodeTimer as Timer.Timer? = null;   // runs while a route line is being decoded
    var askedAt as Number? = null;   // clock() when "Exit NavMap?" went up; null when it isn't showing
    private const ASK_MS = 10000;    // unanswered this long, it goes away again

    function initialize() {
        AppBase.initialize();
        model = new NavModel();
        link = new NavLink(model);
    }

    /**
     * Seven days free, then the platform refuses to start NavMap until the app is unlocked in the Connect IQ Store
     * (see the trialMode block in manifest.xml). The store asks this on every launch, and a return of 0 is what makes
     * it refuse, so this function is the whole gate: no screen has to police it, and there is nothing in the app for
     * the user to get round.
     *
     * The clock starts on the first navigation, not the first launch: setup days and days the app sat unopened don't
     * burn the trial. Before that, this returns the full TRIAL_DAYS. The start is kept in application storage, so it
     * survives restarts and updates but not uninstalling, which clears storage. Garmin's own unlock state is what
     * decides afterwards, not this.
     */
    function getTrialDaysRemaining() as Number or Null {
        if (!isTrial()) {
            return null;   // bought: Garmin doesn't ask, and NavBridge shows no trial card
        }
        return trialDaysLeft();
    }

    /** Starts the trial clock, once, when the first navigation reaches the watch. */
    function startTrialIfNeeded() as Void {
        if (!isTrial()) {
            return;
        }
        if (Application.Storage.getValue(TRIAL_START_KEY) instanceof Number) {
            return;
        }
        try {
            Application.Storage.setValue(TRIAL_START_KEY, Time.now().value());
            _trialLabelAt = -1000000;
            System.println("trial started");
        } catch (e) {
            // Storage full: the trial still counts down, it just can't remember when it began, so it restarts
            // next launch rather than locking someone out early. The store keeps the real unlock state.
        }
    }

    /** When the trial ends (Unix seconds), or 0 when it hasn't started or the app is unlocked. */
    function trialEndsAt() as Number {
        if (!isTrial()) {
            return 0;
        }
        var start = Application.Storage.getValue(TRIAL_START_KEY);
        if (!(start instanceof Number)) {
            return 0;
        }
        return (start as Number) + TRIAL_DAYS * SECONDS_PER_DAY;
    }

    /** Days left in the trial: -1 when unlocked, TRIAL_DAYS before the first navigation, 0 once it has ended. */
    function trialDaysLeft() as Number {
        if (!isTrial()) {
            return -1;
        }
        var start = Application.Storage.getValue(TRIAL_START_KEY);
        if (!(start instanceof Number)) {
            return TRIAL_DAYS;
        }
        return trialDaysLeftFrom(start as Number);
    }

    /** "TRIAL 3d" on the watch, or "" when unlocked or not started yet. Cached: drawn every frame. */
    function trialLabel() as String {
        var now = clock();
        if (now - _trialLabelAt < 60000) {
            return _trialLabel;
        }
        _trialLabelAt = now;
        _trialLabel = "";
        if (isTrial()) {
            var start = Application.Storage.getValue(TRIAL_START_KEY);
            if (start instanceof Number) {
                var left = trialDaysLeftFrom(start as Number);
                if (left > 0) {
                    _trialLabel = "TRIAL " + left.toString() + "d";
                }
            }
        }
        return _trialLabel;
    }

    private function trialDaysLeftFrom(start as Number) as Number {
        var elapsed = Time.now().value() - start;
        if (elapsed < 0) {
            elapsed = 0;
        }
        var left = TRIAL_DAYS - (elapsed / SECONDS_PER_DAY);
        return left > 0 ? left : 0;
    }

    function onStart(state as Dictionary?) as Void {
        _startedAt = clock();
        // For NavBridge's log: Garmin closes an app opened from the glance list after a while without a button
        // press, and not one opened from the app list.
        if (state != null && state[:launchedFromGlance] == true) {
            _glance = true;
        }
        // Storage "run" holds when this run started (UTC seconds) until onStop clears it. Still there now, the last run
        // never got to onStop: it crashed, or the watch lost power. NavLink tells NavBridge, for its log.
        var last = Application.Storage.getValue("run");
        if (last instanceof Number) {
            link.crashedRun = last;
        }
        try {
            Application.Storage.setValue("run", Time.now().value());
        } catch (e) {
            // Storage full: NavMap runs all the same, it just can't tell a crash next time.
        }
        startGps();
        Communications.registerForPhoneAppMessages(method(:onPhone));
    }

    // Every satellite system the watch has (on the FR165: GPS, GLONASS, Galileo and BeiDou), not just GPS,
    // which is what Connect IQ uses by default. Garmin's manual: faster position acquisition than GPS only,
    // for a little more battery.
    private function startGps() as Void {
        if (Position has :hasConfigurationSupport && Position has :CONFIGURATION_GPS_GLONASS_GALILEO_BEIDOU_L1
                && Position.hasConfigurationSupport(Position.CONFIGURATION_GPS_GLONASS_GALILEO_BEIDOU_L1)) {
            try {
                Position.enableLocationEvents({
                    :acquisitionType => Position.LOCATION_CONTINUOUS,
                    :configuration => Position.CONFIGURATION_GPS_GLONASS_GALILEO_BEIDOU_L1
                }, method(:onPosition));
                System.println("gps: all satellite systems");
                return;
            } catch (e) {
                // Refused after all: GPS alone, as before.
            }
        }
        Position.enableLocationEvents(Position.LOCATION_CONTINUOUS, method(:onPosition));
        System.println("gps: GPS only");
    }

    function onStop(state as Dictionary?) as Void {
        var timer = _timer;
        if (timer != null) {
            timer.stop();
        }
        Application.Storage.deleteValue("run");   // closed normally: see onStart
        Position.enableLocationEvents(Position.LOCATION_DISABLE, method(:onPosition));
        if (model.phoneAnswered && !link.viaCloud()) {
            // With how long NavMap ran and why it closes: with no "why", the watch closed it, and NavBridge asks it
            // to open NavMap again if Google Maps is still navigating.
            var bye = {"t" => "bye", "id" => link.session, "up" => (clock() - _startedAt) / 1000} as Dictionary<String, String or Number>;
            var why = closeWhy;
            if (why != null) {
                bye["why"] = why;
            }
            if (state != null && state[:suspend] == true) {
                bye["sus"] = 1;
            }
            send(bye);
        }
    }

    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        var view = new MapView(model);
        _view = view;
        var timer = new Timer.Timer();
        timer.start(method(:onTick), 1000, true);
        _timer = timer;
        link.tick();   // the first question now, not a second from now
        return [view, new MapDelegate(view)];
    }

    function onTick() as Void {
        var now = clock();
        // Exit confirmed, the navigation ended 5 s ago, or nothing to show for ten minutes: NavMap closes, back to
        // the watch face. "Exit NavMap?" goes first if it is up, then the map a second later.
        var endAt = model.endAt;
        if (exitRequested) {
            closeWhy = "u";
        } else if (model.checkAge(now) || (endAt != null && now - endAt > 5000)) {
            closeWhy = "e";
        }
        var asked = askedAt;
        if (asked != null && (closeWhy != null || now - asked > ASK_MS)) {
            askedAt = null;
            WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
            return;
        }
        var timer = _timer;
        if (closeWhy != null && timer != null) {
            timer.stop();
            WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
            return;
        }
        tickPhone();
        var on = screenOn();
        // Lit by NavMap itself for a turn, nobody need be looking.
        if (on && !_screenOn && now - model.litAt > 3000) {
            link.looked(now);
        }
        _screenOn = on;
        link.tick();
        var urgent = model.updateLive();
        if (urgent) {
            model.alertUser();
        }
        model.keepAwake();
        decodeSoon();
        var view = _view;
        if (view != null) {
            view.maybeFetch();
        }
        redraw(urgent);
    }

    // A long line is decoded in slices, because the watch stops an app that runs too long at once: 50 ms apart, so it is
    // there in a blink rather than after a few ticks of the 1 s timer.
    function decodeSoon() as Void {
        if (model.decoding() && _decodeTimer == null) {
            var timer = new Timer.Timer();
            timer.start(method(:onDecode), 50, true);
            _decodeTimer = timer;
        }
    }

    function onDecode() as Void {
        model.decodeStep();
        var timer = _decodeTimer;
        if (!model.decoding() && timer != null) {
            timer.stop();
            _decodeTimer = null;
            redraw(true);
        }
    }

    function onPosition(info as Position.Info) as Void {
        model.onPosition(info);
        // On a trip of our own each fix brings the exact distance: buzz with it, not up to a second later.
        if (model.trip != null && model.updateLive()) {
            model.alertUser();
        }
        _gpsAt = clock();
        frame();
    }

    // Asks for a new frame. The GPS, the 1 s timer, each turn answer and each map picture each asked for one,
    // and a frame redraws the whole turned map, so the watch drew it about three times a second (measured in
    // the simulator) though the position changes once. Now the GPS sets the pace: each fix is drawn at once,
    // and what comes in between shows with the next fix, within a second. Without GPS events the 1 s timer
    // draws. now is for what can't wait, such as the moment a turn buzzes.
    function redraw(now as Boolean) as Void {
        var t = clock();
        if (now || (t - _gpsAt > 1500 && t - _drawAt >= 900)) {
            frame();
        }
    }

    private function frame() as Void {
        _drawAt = clock();
        WatchUi.requestUpdate();
    }

    // Connect IQ phone messages: the second way NavBridge reaches the watch, besides NavLink.
    function onPhone(msg as Communications.PhoneAppMessage) as Void {
        var data = msg.data;
        if (data instanceof Dictionary && "where".equals(data["t"] as Object?)) {
            model.phoneAnswered = true;
            send(withPosition({"t" => "pos"}));
            return;
        }
        var urgent = model.onPhoneMessage(data);
        if (urgent) {
            model.alertUser();
        }
        redraw(urgent);
    }

    // Called every second. Says hello over Connect IQ until NavBridge answers either way.
    function tickPhone() as Void {
        if (model.phoneAnswered || link.onIPhone() || !System.getDeviceSettings().phoneConnected) {
            return;
        }
        var now = clock();
        if (now - _helloAt < (_hellos < 6 ? 5000 : 30000)) {
            return;
        }
        _helloAt = now;
        _hellos++;
        // "kh": a fingerprint of the pairing token. Coming through Garmin Connect, it lets NavBridge pair this NavMap
        // in place of one paired before, e.g. after a reinstall, without the user tapping Pair.
        var hello = withPosition({"t" => "hello", "v" => 2, "kh" => Keys.tokenHash()});
        hello["te"] = trialEndsAt();
        hello["tr"] = trialDaysLeft();
        if (_glance) {
            hello["g"] = 1;
        }
        send(hello);
    }

    private function withPosition(msg as Dictionary<String, String or Number>) as Dictionary<String, String or Number> {
        var lat = model.lat;
        var lon = model.lon;
        // As in NavLink: only once the user has agreed in NavBridge, which is when it hands over the key.
        if (lat != null && lon != null && Keys.mapsKey() != null) {
            msg["la"] = Math.round(lat * 100000.0d).toNumber();
            msg["lo"] = Math.round(lon * 100000.0d).toNumber();
        }
        return msg;
    }

    // The Connect IQ simulator (SDK 9.1 and 9.2) segfaults on any transmit over its phone link
    // (Garmin bug CIQQA-4579), so the simulator build (tools/build-watch.sh fr165 --sim,
    // watch/sim.jungle) never transmits. NavLink works there as on the watch.
    (:noTransmit)
    private function send(msg as Dictionary<String, String or Number>) as Void {
    }

    (:transmit)
    private function send(msg as Dictionary<String, String or Number>) as Void {
        try {
            Communications.transmit(msg as Dictionary<Communications.TransmitKeyType, Communications.TransmitType>, null, new PhoneListener());
        } catch (e) {
            // Phone gone; the hello is repeated once it's back.
        }
    }
}

class PhoneListener extends Communications.ConnectionListener {
    function initialize() {
        ConnectionListener.initialize();
    }

    function onComplete() as Void {
    }

    function onError() as Void {
        // Phone app not installed or not connected; NavLink keeps asking on its own.
    }
}

// Whether the screen is fully on: not dimmed, and not off.
function screenOn() as Boolean {
    return !(System has :getDisplayMode) || System.getDisplayMode() == System.DISPLAY_MODE_HIGH_POWER;
}

function getApp() as NavMapApp {
    return Application.getApp() as NavMapApp;
}
