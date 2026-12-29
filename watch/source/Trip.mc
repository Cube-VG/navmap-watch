import Toybox.Lang;
import Toybox.Math;
import Toybox.WatchUi;

enum { TRIP_ON, TRIP_OFF, TRIP_DONE }

// A whole trip from the cloud bridge (bridge/src/trip.js), for a watch whose phone is an iPhone. The watch holds the
// line and its turns and finds its own way along them from the GPS, so the next turn is there the moment the last one
// is passed: nothing is asked of the phone, and no internet is needed until the next stretch of a long trip.
class Trip {
    var version as Number;
    var line as Array<Number>? = null;      // flat [lat*1e5, lon*1e5, ...]
    var at as Number = 0;                   // the segment we're on: the index in line of its first number
    var part as Float = 0.0;                // and how far along it, 0 to 1
    var turn as Number = 0;                 // which turn is next. The rest is about that one:
    var text as String = "";
    var arrow as String = "";
    var meters as Number = 0;               // to it
    var seconds as Number = 0;              // to the end of the trip

    private var _along as Array<Float> = [] as Array<Float>;   // metres along the line to each point
    private var _turns as Array<String>;
    private var _arrows as Dictionary;
    private var _start as Number;           // metres along the trip where this stretch starts
    private var _toEnd as Boolean;          // the stretch reaches the destination
    private var _limit as Float;            // further than this from the line (squared, 1e-5 degrees) is off it
    private var _turnAt as Float = 0.0;     // metres along to the next turn
    private var _after as Number = 0;       // seconds left once there
    private var _legM as Number = 1;        // the leg that leads to it
    private var _legS as Number = 0;
    private var _pos as Float = 0.0;        // metres along the line
    private var _most as Float = 0.0;       // the furthest that has been
    private var _off as Number = 0;         // fixes in a row off the line
    private var _joined as Boolean;         // we have been on the line. Before that,
    private var _reach as Float = -1.0;     // how far from it still counts as on our way there
    private var _sD2 as Float = -1.0;       // search()'s answer
    private var _sAt as Number = 0;
    private var _sT as Float = 0.0;

    private const UNIT_M = 1.1132;          // 1e-5 degrees of latitude
    private const OFF_M = 45.0;
    private const OFF_FIXES = 4;            // this many in a row, a second each, before asking for a new route
    private const PAST_M = 8.0;             // a turn is behind us this far after it
    private const BACK_M = 60.0;            // going back along the line this far is off it too
    private const WRONG_WAY = 1300.0;       // added (squared) for a road that leads the other way: 40 m
    private const ARRIVE_M = 20.0;
    private const NEAR_END_M = 80.0;        // leaving the line this close to its end (to park) is arriving
    private const LEAVE_M = 60.0;           // a trip starts on the road, we may start in a yard: this much further is lost

    function initialize(data as Dictionary) {
        version = data["rv"] as Number;
        _turns = data["S"] as Array<String>;
        var sent = data["A"];
        _arrows = sent instanceof Dictionary ? sent : WatchUi.loadResource(Rez.JsonData.Arrows) as Dictionary;
        _start = data["m0"] as Number;
        _joined = _start > 0;
        _toEnd = (data["end"] as Number) == 1;
        var limit = (OFF_M + (data["tol"] as Number)) / UNIT_M;
        _limit = (limit * limit).toFloat();
    }

    // Whether an answer has all a trip needs.
    static function whole(data as Dictionary) as Boolean {
        var turns = data["S"];
        if (!(turns instanceof Array) || turns.size() == 0) {
            return false;
        }
        if (data["rv"] instanceof Number && data["m0"] instanceof Number && data["tol"] instanceof Number &&
                data["end"] instanceof Number && data["P"] instanceof String) {
            return true;
        }
        return false;
    }

    // The line, once it is decoded.
    function begin(points as Array<Number>) as Void {
        line = points;
        var n = points.size() / 2;
        var along = new [n] as Array<Float>;
        along[0] = 0.0;
        // One cosine for the line: over the 15 km of a stretch it changes by less than 0.2 %.
        var c = Math.cos(points[0] * Math.PI / 18000000.0).toFloat();
        for (var i = 1; i < n; i++) {
            var dy = (points[2 * i] - points[2 * i - 2]).toFloat();
            var dx = (points[2 * i + 1] - points[2 * i - 1]) * c;
            along[i] = along[i - 1] + Math.sqrt(dx * dx + dy * dy).toFloat() * UNIT_M;
        }
        _along = along;
        read();
    }

    // The arrow of the next turn, as NavModel.buildArrowRuns reads it.
    function arrowText() as String {
        var a = _arrows[arrow];
        return a instanceof String ? a : "";
    }

    // Metres along the whole trip, for asking for its next stretch.
    function along() as Number {
        return _start + _pos.toNumber();
    }

    // Half of this stretch is behind us, or its turns run out.
    function wantsMore() as Boolean {
        return !_toEnd && (_pos > _along[_along.size() - 1] / 2 || turn + 1 >= _turns.size());
    }

    // A new position: where on the line it is, and what comes next.
    function step(lat5 as Number, lon5 as Number, speed as Float, heading as Float, ms as Number) as Number {
        var c = Math.cos(lat5 * Math.PI / 18000000.0).toFloat();
        var moving = speed > 1.0;   // from here on the heading is the way we go (NavModel.onPosition)
        var hx = moving ? Math.sin(heading).toFloat() : 0.0;
        var hy = moving ? Math.cos(heading).toFloat() : 0.0;
        // Only as far on as we can have come: where a road is driven twice, or there and back, the line passes the
        // same place again.
        search(at, _pos + speed * ms / 500.0 + 60.0, lat5, lon5, c, hx, hy, WRONG_WAY);
        if (_sD2 > _limit && _joined && moving) {
            // A GPS gap or a short cut: the line may pick up further on, going our way. Else we've left it. (Not before
            // we've joined it: a trip that starts with a U-turn comes back past its own start.)
            search(at, _along[_along.size() - 1], lat5, lon5, c, hx, hy, 1.0e9);
        }
        var limit = _limit;
        if (_sD2 <= limit) {
            _joined = true;
        } else if (!_joined) {
            if (_reach < 0) {
                var d = Math.sqrt(_sD2) + LEAVE_M / UNIT_M;
                _reach = (d * d).toFloat();
            }
            limit = _reach;
        }
        var found = _sD2 <= limit;
        if (found) {
            at = _sAt;
            part = _sT;
            var k = at / 2;
            _pos = _along[k] + (_along[k + 1] - _along[k]) * part;
            if (_pos > _most && _joined) {
                _most = _pos;
            }
        }
        if (found && !(moving && _pos < _most - BACK_M)) {
            _off = 0;
        } else {
            _off++;
        }
        while (_pos > _turnAt + PAST_M && turn + 1 < _turns.size()) {
            turn++;
            read();
        }
        var left = _turnAt - _pos;
        meters = left > 0 ? left.toNumber() : 0;
        var share = left / _legM;
        seconds = _after + (_legS * (share < 0 ? 0.0 : (share > 1 ? 1.0 : share))).toNumber();
        if (_toEnd && turn == _turns.size() - 1 && (left <= ARRIVE_M || (_off >= OFF_FIXES && left <= NEAR_END_M))) {
            return TRIP_DONE;
        }
        return _off >= OFF_FIXES ? TRIP_OFF : TRIP_ON;
    }

    // "point|arrow|seconds left after it|metres of its leg|seconds of its leg|text". Read only when it comes up.
    private function read() as Void {
        var f = splitLine(_turns[turn], 5);
        if (f == null) {
            return;
        }
        var k = num(f[0]);
        _turnAt = _along[k < _along.size() ? k : _along.size() - 1];
        arrow = f[1];
        _after = num(f[2]);
        _legM = num(f[3]) > 0 ? num(f[3]) : 1;
        _legS = num(f[4]);
        text = f[5];
    }

    private function num(s as String) as Number {
        var n = s.toNumber();
        return n != null ? n : 0;
    }

    // The nearest segment from index `from` on, up to `far` metres along. Sets _sAt, _sT and _sD2.
    private function search(from as Number, far as Float, lat5 as Number, lon5 as Number, c as Float, hx as Float, hy as Float, wrongWay as Float) as Void {
        var r = line;
        _sD2 = 1.0e12;
        if (r == null) {
            return;
        }
        var end = r.size() - 3;
        for (var i = from; i < end && (i == from || _along[i / 2] <= far); i += 2) {
            // From us to the segment's start, and along the segment, with us at (0, 0).
            var ax = (r[i + 1] - lon5) * c;
            var ay = (r[i] - lat5).toFloat();
            var dx = (r[i + 3] - r[i + 1]) * c;
            var dy = (r[i + 2] - r[i]).toFloat();
            var len2 = dx * dx + dy * dy;
            var t = 0.0;
            if (len2 > 0.0) {
                t = -(ax * dx + ay * dy) / len2;
                t = t < 0.0 ? 0.0 : (t > 1.0 ? 1.0 : t);
            }
            var qx = ax + t * dx;
            var qy = ay + t * dy;
            var d2 = qx * qx + qy * qy;
            var dot = dx * hx + dy * hy;
            if (dot < 0.0 && dot * dot > 0.25 * len2) {
                d2 += wrongWay;
            }
            if (d2 < _sD2) {
                _sD2 = d2;
                _sAt = i;
                _sT = t;
            }
        }
    }
}

// "350 m", "1.2 km", "12 km"; "300 ft", "0.4 mi" on a watch set to miles. Rounded as Google Maps rounds.
function distanceText(m as Number, miles as Boolean) as String {
    if (miles) {
        var ft = m * 3.28084;
        if (ft < 1000) {
            return ((ft / 50 + 0.5).toNumber() * 50) + " ft";
        }
        var mi = m / 1609.344;
        return (mi < 10 ? mi.format("%.1f") : mi.format("%d")) + " mi";
    }
    if (m < 995) {
        return ((m + 5) / 10 * 10) + " m";
    }
    return (m < 9950 ? (m / 1000.0).format("%.1f") : ((m + 500) / 1000).toString()) + " km";
}

// "a|b|c": the first n fields and the rest (which may itself hold '|').
function splitLine(s as String, n as Number) as Array<String>? {
    var out = [] as Array<String>;
    for (var k = 0; k < n; k++) {
        var at = s.find("|");
        if (at == null) {
            return null;
        }
        out.add(s.substring(0, at) as String);
        s = s.substring(at + 1, s.length()) as String;
    }
    out.add(s);
    return out;
}
