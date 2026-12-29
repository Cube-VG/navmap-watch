import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.Math;
import Toybox.PersistedContent;
import Toybox.System;
import Toybox.WatchUi;

// NavBridge answers on the phone itself. Garmin Connect runs the watch's web requests on the phone, and
// plain HTTP is allowed to 127.0.0.1, so this is the same path the map pictures take. It doesn't depend
// on Connect IQ phone messages, which Garmin Connect for Android stopped delivering (bug CIQQA-4631).
const NAV_URL = "http://127.0.0.1:18165/nav";

// Apple lets no app read Google Maps' turns, so on an iPhone there is no NavBridge. There our own server answers
// (bridge/), with the whole trip at once instead of turn after turn: see Trip. The watch knows which phone it is on
// (phoneOs), so there NavBridge is never asked: on some iPhones that question is never answered and holds up the next.
(:transmit) const CLOUD_URL = "https://navmap.download/iphone/nav";
(:noTransmit) const CLOUD_URL = "http://127.0.0.1:18166/iphone/nav";   // the simulator build: bridge/tools/dev.mjs
// Each question wakes the iPhone's mobile radio, which then stays on for several seconds: the questions are what NavMap
// costs its battery. So the watch asks when there may be news, which is when someone looks at it, and seldom otherwise.
const ARROW_SET = "1";          // the arrow shapes in resources/arrows, see bridge/tools/make-arrows.mjs
const CLOUD_IDLE_MS = 1700;     // waiting for a place to be shared, LOOK_MS long after a look at the watch
const CLOUD_DOZE_MS = 20000;    // and after that
const LOOK_MS = 45000;
const CLOUD_TRIP_MS = 300000;   // on a trip: only to hear of another place, or of a stop
const TRIP_LOOK_MS = 10000;     // the same after a look at the watch, this long after the last question at the soonest
const TRIP_TRIES = 3;           // and this often in a row when no answer comes
const TRIP_JOIN_MS = 60000;     // and right after a map picture, while the radio is still on
const FIRST_WAIT_MS = 4000;     // for NavBridge's first answer: it takes a second or two, or nobody is there
const PHONE_WAIT_MS = 8000;     // and when it is asked again after that: this phone may be slow
const CODE_MS = 3000;           // on an iPhone, while the code is on screen or on its way
const START_FAILS = 2;          // failures before the cloud bridge is asked too, on a watch NavBridge once answered
const REROUTE_GAP_MS = 10000;   // doubled for each new route we don't stay on for a minute, up to eight times

// One poll. As with ImageReq, each has its own callback object, so an answer that comes after NavLink gave up on
// it and asked again is recognised and dropped: it may be older than what is on screen.
class NavReq {
    private var _link as NavLink;
    private var _id as Number;

    function initialize(link as NavLink, id as Number) {
        _link = link;
        _id = id;
    }

    function onAnswer(code as Number, data as Dictionary or String or PersistedContent.Iterator or Null) as Void {
        if (_link.awaits(_id)) {   // not for one that dropQuestion() cancels: tick() is then asking the next one itself
            _link.onAnswer(_id, code, data);
            _link.tick();          // the next question may be due now, not at the next second
        }
    }
}

// Asks NavBridge for the current turn every 2 s while navigating, every second in the last 500 m before a
// turn, every 5 s otherwise.
class NavLink {
    var fails as Number = 0;   // requests in a row that got no answer
    var refused as Boolean = false;   // NavBridge answered 403: this watch isn't paired with it (yet)
    // This run of NavMap, in each poll and in the bye: a poll that reaches NavBridge after the bye, held up on the
    // way, then isn't taken for NavMap opening again. The timer differs at each start.
    var session as Number;
    // When the last run started, if it never closed normally (see NavMapApp.onStart): sent as "cr" until NavBridge answers.
    var crashedRun as Number? = null;

    private var _m as NavModel;
    private var _inFlight as Boolean = false;
    private var _reqId as Number = 0;   // of the poll whose answer is awaited or was last taken
    private var _sentAt as Number = 0;
    private var _nextAt as Number = 0;
    // Who answers: NavBridge or the cloud bridge, kept in storage as "via" once one has, so the next start asks the
    // right one first. Until then, and while NavBridge doesn't answer (START_FAILS, VIA_FAILS), both are asked in turn.
    var cloud as Boolean = false;                 // the last question went to the cloud bridge
    var phoneAsleep as Boolean = false;           // it got no further than the phone: Garmin Connect isn't running there
    var cloudError as Number? = null;             // what its last question came to, when that wasn't an answer (0: silence)
    private var _newCode as String? = null;       // "np" for the next question: "1" asks for a pairing code, "0" ends it
    private var _via as String? = null;           // "phone", "cloud" or null
    private const VIA_FAILS = 3;
    private var _phoneThere as Boolean = false;   // NavBridge has answered since NavMap opened
    private var _phoneWait as Number = FIRST_WAIT_MS;
    private var _keepCode as Boolean = false;     // asked for with the menu button while NavBridge was the one to ask
    private var _rerouteAt as Number = 0;         // not before this
    private var _reroutes as Number = 0;
    private var _reroutedAt as Number = 0;
    private var _lookedAt as Number;              // the screen last came on, or NavMap opened
    private var _os as Number? = null;            // of the phone at the last tick, see phoneOs()
    private var _askAt as Number? = null;         // on a trip: ask then, without waiting for CLOUD_TRIP_MS
    private var _askTwice as Boolean = false;     // and once more TRIP_LOOK_MS later
    private var _wantsPlace as Boolean = false;   // the cloud bridge has a place for us and asks where we are

    function initialize(model as NavModel) {
        _m = model;
        session = System.getTimer();
        _lookedAt = session;
        var via = Application.Storage.getValue("via");
        if (via instanceof String) {
            _via = via;
        } else if (Keys.mapsKey() != null) {
            _via = "phone";                       // paired with NavBridge before there was a cloud bridge
        }
        cloud = "cloud".equals(_via);
    }

    // System.PHONE_OS_*, or null when the watch can't tell (before API 5.1, or no phone).
    static function phoneOs() as Number? {
        var settings = System.getDeviceSettings();
        return settings.phoneConnected && settings has :phoneOperatingSystem ? settings.phoneOperatingSystem as Number? : null;
    }

    function onIPhone() as Boolean {
        return _os == 2;                          // System.PHONE_OS_IOS, which watches before API 5.1 don't have
    }

    // Another phone than before, or the first one: who can answer there?
    function onPhoneOs(os as Number?) as Void {
        if (os == null || os == _os) {
            return;
        }
        _os = os;
        if (_m.navActive || _m.trip != null) {
            return;
        }
        if (onIPhone()) {
            if (!cloud) {
                dropQuestion();
                cloud = true;
            }
        } else if (os == 1 && viaCloud()) {       // System.PHONE_OS_ANDROID: NavBridge may be there, it is asked first
            dropQuestion();
            _via = null;
            cloud = false;
        }
    }

    // The cloud bridge knows this watch: it may have our position, and says what we wait for.
    function viaCloud() as Boolean {
        return "cloud".equals(_via);
    }

    // The menu button, while nothing is being shown: a code for an iPhone, also on a watch that has one or an Android
    // phone already, or no code any more.
    function toggleCode() as Void {
        if (_m.navActive || _m.trip != null || (awaitsCode() && _inFlight && _m.pairCode == null)) {
            return;                               // the code is already on its way
        }
        var hide = _keepCode && _m.pairCode != null;
        if (hide) {
            _m.pairCode = null;
        } else {
            _newCode = _m.pairCode != null ? "0" : "1";
        }
        _keepCode = !hide && "phone".equals(_via) && !onIPhone();
        _nextAt = 0;
        dropQuestion();
        cloud = !hide || onIPhone();
        tick();
        getApp().redraw(true);
    }

    // No longer waits for the answer to the last question, and takes it out of the way of the next one. That one goes
    // out a tick later: the watch might cancel it as well.
    private function dropQuestion() as Void {
        _reqId++;
        if (_inFlight && !_phoneThere && !_m.navActive) {
            Communications.cancelAllRequests();   // not once NavBridge is there: a map picture may be on its way
            _nextAt = System.getTimer() + 500;
        }
        _inFlight = false;
    }

    // Nobody has answered yet and the cloud bridge is being asked: its answer brings the code.
    function awaitsCode() as Boolean {
        return cloud && !viaCloud();
    }

    // The screen came on because someone looks at it: they may have just shared a place.
    function looked(now as Number) as Void {
        _lookedAt = now;
        if (!viaCloud()) {
            return;
        }
        if (_m.trip == null || fails > 0) {
            _nextAt = now;
        }
        _askAt = now - _sentAt >= TRIP_LOOK_MS ? now : _sentAt + TRIP_LOOK_MS;
        // Standing or on foot, they may look before the phone has sent the place off. The radio is still on then.
        _askTwice = _m.speed < 3.0;
    }

    // A map picture has just come through the phone.
    function radioIsOn(now as Number) as Void {
        if (_askAt == null && now - _sentAt >= TRIP_JOIN_MS) {
            _askAt = now;
        }
    }

    // The next question after one the cloud bridge answered. On a trip, cloudParams() decides.
    function cloudWaitMs(now as Number) as Number {
        return _m.trip != null || _wantsPlace || now - _lookedAt < LOOK_MS ? CLOUD_IDLE_MS : CLOUD_DOZE_MS;
    }

    // And after one that got no answer: 5, 10, 20, 40 s. Without a signal the phone's radio searches at full power.
    // Off the route no more than 20 s, because then the rider waits for the answer.
    function cloudRetryMs() as Number {
        var most = _m.offTrip ? 2 : 3;
        return 5000 << (fails > most ? most : (fails > 0 ? fails - 1 : 0));
    }

    private function settle(via as String) as Void {
        if (!via.equals(_via)) {
            _via = via;
            try {
                Application.Storage.setValue("via", via);
            } catch (e) {
                // Storage full: found out again at the next start.
            }
        }
    }

    // Until the watch is paired. Without an iPhone, NavBridge is asked in between.
    private function codeMs() as Number {
        return onIPhone() ? CODE_MS : 1500;
    }

    // After an answer or a failure: who is asked next.
    private function chooseNext() as Void {
        var via = _via;
        if ("cloud".equals(via)) {
            _keepCode = false;
        }
        if (onIPhone()) {
            cloud = true;
        } else if (via == null || _keepCode || ("phone".equals(via) && fails >= (_phoneThere ? VIA_FAILS : START_FAILS) && !refused && !_m.navActive)) {
            cloud = !cloud;
        } else {
            cloud = "cloud".equals(via);
        }
    }

    // What the cloud bridge is asked, or null when there is nothing to ask it yet.
    function cloudParams(now as Number) as Dictionary<String, String>? {
        var trip = _m.trip;
        var params = {"k" => Keys.token(), "kf" => Keys.mapsKeyTail(), "rv" => (trip != null ? trip.version : 0).toString(), "aw" => ARROW_SET} as Dictionary<String, String>;
        if (_m.doneTrip != 0) {
            params["dn"] = _m.doneTrip.toString();
        }
        if (_wantsPlace) {
            // Without a position it can only say the same again, or that the trip was called off.
            if (_m.lat == null && _newCode == null && now - _sentAt < CLOUD_DOZE_MS) {
                return null;
            }
        } else if (trip != null) {
            if (_m.offTrip) {
                if (now < _rerouteAt) {
                    return null;
                }
                params["off"] = "1";
            } else if (trip.wantsMore()) {
                params["mt"] = trip.along().toString();
                return params;                    // where on the trip is enough
            } else {
                if (now - _reroutedAt > 60000) {
                    _reroutes = 0;
                }
                var askAt = _askAt;
                return (askAt != null && now >= askAt) || (fails > 0 && fails < TRIP_TRIES) || now - _sentAt >= CLOUD_TRIP_MS ? params : null;
            }
        }
        var newCode = _newCode;
        if (newCode != null) {
            params["np"] = newCode;
            return params;
        }
        // A position the watch had when NavMap opened is recent enough to start from (see NavModel.initialize).
        var lat = _m.lat;
        var lon = _m.lon;
        if (viaCloud() && lat != null && lon != null) {
            params["la"] = Math.round(lat * 100000.0d).toNumber().toString();
            params["lo"] = Math.round(lon * 100000.0d).toNumber().toString();
            if (_m.speed > 2.0) {
                params["hd"] = ((Math.toDegrees(_m.heading).toNumber() + 360) % 360).toString();
            }
        }
        return params;
    }

    private function askCloud(now as Number) as Void {
        var params = cloudParams(now);
        if (params == null) {
            return;
        }
        if (params.hasKey("off")) {
            _rerouteAt = now + (REROUTE_GAP_MS << (_reroutes > 3 ? 3 : _reroutes));
            _reroutes++;
            _reroutedAt = now;
        }
        send(CLOUD_URL, params, now);
    }

    // Adaptive polling: NavModel.liveMeters counts down from the watch's own GPS, so polls to the phone
    // only need to happen often enough to detect turn transitions or rerouting. Backing off saves phone CPU/BLE wakeups.
    private function pollIntervalMs() as Number {
        if (!_m.navActive) {
            return 5000;
        }
        var m = _m.liveMeters;
        if (m < 0) {
            return 3000;
        }
        if (_m.hasFix && _m.speed < 1.0) {
            return 12000;
        }
        if (m > 1000) {
            return 15000;
        }
        if (m > 300) {
            return 6000;
        }
        if (m > 100) {
            return 3000;
        }
        return 1500;
    }

    // Called every second.
    function tick() as Void {
        var now = System.getTimer();
        onPhoneOs(phoneOs());
        if (_inFlight) {
            if (now - _sentAt < (cloud || _phoneThere || _m.navActive ? 15000 : _phoneWait)) {
                return;
            }
            // The answer was lost. On an iPhone nobody may ever answer NavBridge's question, so after one such wait the
            // cloud bridge is asked too.
            _nextAt = now;
            dropQuestion();
            if (cloud) {
                cloudError = 0;
            } else {
                _phoneWait = PHONE_WAIT_MS;
            }
            fails = cloud || _phoneThere || fails >= VIA_FAILS ? fails + 1 : VIA_FAILS;
            refused = false;
            chooseNext();
        }
        if (_m.navActive && _m.liveMeters >= 0 && _m.liveMeters <= 100 && now >= _sentAt + 1200 && _nextAt > now) {
            _nextAt = now;
        }
        // Arrived, NavMap closes in 5 s: the cloud bridge must hear of it before, or this trip is back at the next start.
        var arrived = _m.doneTrip != 0 && now - _sentAt >= 2000;
        if ((now < _nextAt && !arrived) || !System.getDeviceSettings().phoneConnected) {
            return;
        }
        if (cloud) {
            askCloud(now);
            return;
        }
        var app = getApp();
        var mapErr = -1;
        var lastMapErr = app.mapErr;
        if (lastMapErr != null) {
            mapErr = lastMapErr;
        }
        var params = {"k" => Keys.token(), "kf" => Keys.mapsKeyTail(), "ah" => _m.arrowHash.toString(), "rv" => _m.routeVersion.toString(), "c" => "1", "s" => session.toString(), "z" => _m.zoom.toString(), "cw" => _m.creditW.toString(), "te" => app.trialEndsAt().toString(), "tr" => app.trialDaysLeft().toString(), "me" => mapErr.toString()};
        var lat = _m.lat;
        var lon = _m.lon;
        // The position goes to NavBridge only once the user has agreed there, which is when it hands over the key.
        if (lat != null && lon != null && Keys.mapsKey() != null) {
            params["la"] = Math.round(lat * 100000.0d).toNumber().toString();
            params["lo"] = Math.round(lon * 100000.0d).toNumber().toString();
        }
        var cr = crashedRun;
        if (cr != null) {
            params["cr"] = cr.toString();
        }
        send(NAV_URL, params, now);
    }

    private function send(url as String, params as Dictionary<String, String>, now as Number) as Void {
        _inFlight = true;
        _askAt = _askAt != null && _askTwice ? now + TRIP_LOOK_MS : null;
        _askTwice = false;
        _sentAt = now;
        _reqId++;
        try {
            Communications.makeWebRequest(url, params as Dictionary<Object, Object>, {
                :method => Communications.HTTP_REQUEST_METHOD_GET,
                :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
            }, new NavReq(self, _reqId).method(:onAnswer));
        } catch (e) {
            onAnswer(_reqId, 0, null);   // the watch itself refused: a failure like any other, so the other one is asked
        }
    }

    function awaits(id as Number) as Boolean {
        return id == _reqId;
    }

    function onAnswer(id as Number, code as Number, data as Dictionary or String or PersistedContent.Iterator or Null) as Void {
        if (!awaits(id)) {
            return;
        }
        _inFlight = false;
        if (cloud) {
            onCloud(code, data);
            return;
        }
        var urgent = false;   // a buzz: show the turn with it, not up to a second later
        if (code == 200 && data instanceof Dictionary) {
            if (fails > 0 || !_m.phoneAnswered) {
                System.println("nav answer");
            }
            fails = 0;
            refused = false;
            crashedRun = null;   // NavBridge has it
            _phoneThere = true;
            cloudError = null;
            _m.lagMs = (System.getTimer() - _sentAt) / 2;
            var pairCode = _m.pairCode;
            if (_m.onPhoneMessage(data)) {
                _m.alertUser();
                urgent = true;
            }
            _keepCode = _keepCode && !_m.navActive;
            if (_keepCode) {
                _m.pairCode = pairCode;
            }
            _nextAt = _sentAt + (_keepCode ? 1500 : pollIntervalMs() - 300);
            settle("phone");
        } else {
            refused = code == 403;
            fails++;
            if (fails <= 3) {
                System.println("nav " + code);
            }
            // Quickly at first: on an iPhone the code is only shown once NavBridge is given up on.
            var soon = _via == null || _keepCode || (fails <= VIA_FAILS && !refused && !_m.navActive);
            _nextAt = System.getTimer() + (soon ? (_phoneThere || _m.pairCode != null ? 1000 : 500) : 5000);
            if (refused) {
                settle("phone");   // NavBridge is there, just not paired yet
            }
        }
        chooseNext();
        if (cloud && _m.pairCode == null) {
            _nextAt = System.getTimer();   // nobody is there: someone is looking at the watch for the code
        }
        getApp().redraw(urgent);
    }

    function onCloud(code as Number, data as Dictionary or String or PersistedContent.Iterator or Null) as Void {
        var now = System.getTimer();
        phoneAsleep = code < 0 && code > -200;        // Bluetooth's own error codes, see Toybox.Communications
        cloudError = code == 200 ? null : code;
        if (code == 200 && data instanceof Dictionary) {
            fails = 0;
            _newCode = null;
            _wantsPlace = "fix".equals(data["t"] as Object?);
            _m.onPhoneMessage(data);
            if (_m.pairCode == null) {
                settle("cloud");
                _m.doneTrip = 0;
                _nextAt = _sentAt + cloudWaitMs(now);
            } else {
                _via = null;       // not paired with it (any more): NavBridge may be there instead
                _nextAt = now + codeMs();
            }
            getApp().decodeSoon();
        } else {
            fails++;
            System.println("cloud " + code);
            _nextAt = now + (viaCloud() ? cloudRetryMs() : codeMs());
            if (_m.offTrip) {
                // It never got there, so it doesn't count: again as soon as the phone is back.
                _rerouteAt = _nextAt;
                _reroutes = _reroutes > 0 ? _reroutes - 1 : 0;
            }
        }
        chooseNext();
        getApp().redraw(true);
    }
}
