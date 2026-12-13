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
        _link.onAnswer(_id, code, data);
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

    function initialize(model as NavModel) {
        _m = model;
        session = System.getTimer();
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
        if (_inFlight) {
            if (now - _sentAt < 15000) {
                return;
            }
            _inFlight = false;   // the answer was lost; ask again (the new id drops it if it still comes)
        }
        if (_m.navActive && _m.liveMeters >= 0 && _m.liveMeters <= 100 && now >= _sentAt + 1200 && _nextAt > now) {
            _nextAt = now;
        }
        if (now < _nextAt || !System.getDeviceSettings().phoneConnected) {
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
        _inFlight = true;
        _sentAt = now;
        _reqId++;
        try {
            Communications.makeWebRequest(NAV_URL, params, {
                :method => Communications.HTTP_REQUEST_METHOD_GET,
                :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
            }, new NavReq(self, _reqId).method(:onAnswer));
        } catch (e) {
            _inFlight = false;
            _nextAt = now + 5000;
        }
    }

    function onAnswer(id as Number, code as Number, data as Dictionary or String or PersistedContent.Iterator or Null) as Void {
        if (id != _reqId) {
            return;
        }
        _inFlight = false;
        var urgent = false;   // a buzz: show the turn with it, not up to a second later
        if (code == 200 && data instanceof Dictionary) {
            if (fails > 0 || !_m.phoneAnswered) {
                System.println("nav answer");
            }
            fails = 0;
            refused = false;
            crashedRun = null;   // NavBridge has it
            _m.lagMs = (System.getTimer() - _sentAt) / 2;
            if (_m.onPhoneMessage(data)) {
                _m.alertUser();
                urgent = true;
            }
            _nextAt = _sentAt + pollIntervalMs() - 300;
        } else {
            refused = code == 403;
            fails++;
            if (fails <= 3) {
                System.println("nav " + code);
            }
            _nextAt = System.getTimer() + 5000;
        }
        getApp().redraw(urgent);
    }
}
