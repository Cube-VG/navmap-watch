import Toybox.Application;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Test;
import Toybox.WatchUi;

// Unit tests (monkeyc --unit-test; left out of every other build). The decoders are checked against the vectors
// NavBridge's NavCodecTest uses (android/core/src/test/resources/navcodec/vectors.json, written by
// tools/navcodec-vectors.py): the texts are copied from there, the rectangles are what navcodec.arrow_rects gives.

(:test)
module T {
    function same(a as Array?, b as Array?) as Boolean {
        if (a == null || b == null || a.size() != b.size()) {
            return a == null && b == null;
        }
        for (var i = 0; i < a.size(); i++) {
            if (!(a[i] as Object).equals(b[i] as Object)) {
                return false;
            }
        }
        return true;
    }

    // A poll's answer in the compact form.
    function turn(dm as Number, instr as String) as Dictionary<String, String or Number> {
        return {"n" => dm + "|7|0|" + dm + " m|10:01|" + instr};
    }
}

(:test)
function testArrow(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    var ok = m.buildArrowRuns("") == null;
    ok = ok && T.same(m.buildArrowRuns("D?@@VX@@UY@@TZ@@S[@@R\\@@Q]A@P^@@O_@@N`@@Ma@@Lb@@Kc@@Jd@@IeW@S[C?"), [34, 7, 3, 2, 33, 9, 6, 1, 31, 10, 9, 2, 30, 12, 12, 1, 28, 13, 15, 2, 27, 15, 18, 1, 25, 16, 21, 3, 24, 19, 24, 2, 22, 21, 27, 1, 21, 22, 30, 2, 19, 24, 33, 1, 18, 25, 36, 2, 16, 27, 39, 1, 15, 28, 42, 2, 30, 30, 12, 36]);
    ok = ok && T.same(m.buildArrowRuns("@@?@@@^_@@_`@@no@@^`j?"), [0, 0, 1, 1, 46, 1, 2, 2, 48, 3, 1, 1, 70, 4, 2, 2, 46, 6, 3, 1]);
    ok = ok && T.same(m.buildArrowRuns("o@?o"), [0, 0, 72, 72]);
    return ok;
}

(:test)
function testRoute(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    var ok = true;
    m.startRoute("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    ok = ok && T.same(m.route, [3850000, -12020000, 4070000, -12095000, 4325200, -12645300]);
    m.startRoute("amenAwzqxMeCwEgEfEdEfEfCwD");
    ok = ok && T.same(m.route, [1297633, 7759292, 1297700, 7759400, 1297800, 7759300, 1297701, 7759200, 1297633, 7759292]);
    m.startRoute("amenAwzqxM{@{@iAj@");
    ok = ok && T.same(m.route, [1297633, 7759292, 1297663, 7759322, 1297700, 7759300]);
    m.startRoute("~b`|@}fsia@fEzngtcAemjaR}fsia@");
    ok = ok && T.same(m.route, [-1000000, 17999999, -1000100, -17999999, 8999999, 0]);
    m.startRoute("amenAwzqxMeCwE");
    ok = ok && T.same(m.route, [1297633, 7759292, 1297700, 7759400]);
    // A single point is no line.
    m.startRoute("amenAwzqxM");
    ok = ok && m.route == null;
    return ok;
}

// 1950 characters: read in four steps, and the line appears only when the last is done.
(:test)
function testLongRoute(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    m.startRoute("c|clFb`saQGsO|TjSgH~Qr@gKhTmFhJrUnRwAw@pSrHfRgIcAfTeJbPvIiNcNgK`T{JmKKzTzI`UsInOnEy@xNqHnPoJhDyIsQlLlQeKoJ{N~Kd@xQ_IqS~SaJdTqMzJwEoQ_HiAuW|CwCmK_Cz@zDbHnLuR{WlHxRwJxDqGsE`BsTuBrE}LjSnPwFw@nMmVbBhNgE}@nUwP`S{VuIsJ|CfBmRrA_LwEaKeCrS`RvFiDqRoPzSbTwT{RdDkO}JqQoBxEySHwPxApVoChAfMaMpPqEfT`JcWrEvOgUdHM?wEzRjMuBUcIfFfOoAeIdFeSq@`AuQTfIjNvRvLjNdIcPbIfW_EuKjLdG~EvWtNy@eHj@_MeJrC~OeR}FoM{OgQiUpTeC{WoQwIAMOEjQyDqNS`TxKvStJeBrM~PfBmLtTnQ~WgJjNiHpQv@gMjVnSvJgM\\nNqNzGxAoLv@iDdPrPeEyCuD}D`DpRxNnQ}UbBkU`GsDgRtM_GpVzJwGz@rNcRwHhVoVwG|DcOdRoRhGcGp@hMfAkWvIaHsHyWcF|BuNvIeMoVpKtHSiUnIfKcGoEfAwTdVfVbFeDlGrKiRuL~AqBgTtAt@zR|InQnIaDlKlB|J{D}M_M|WsDwO~AcOrRgPjPDoS_VfKqDrLwAuNvBnReTIsCUqUrRkTzMbMzOfVjNwKwC}OtNcMcLiDaPrA`NaIaIrOtVbWmTqOlQuG}UbOwApKnJfV|GlJhEaFrH{VoKdClGyHy@rObTiUjAiCkPiKaG{@aF~^oPsFxVcBuWhL}LvWsWlN~L~NgDqMkThPqI`TdCsQcG}GoI{DuWfQyIjTbHxKhFhUkWvQmF}B}IfVsV~SiBdCeMiFwLwFfKiRhF}BoFcHqDmFdHuRmGlGwI`KsBfOs@fPAgBxCjS}PrHkAjSlJyPrDdPuWbNyScOgPr@zNxGfO{C~IwU~QMcErMuPtItMc[kBhB}@nKdArCbReTr@xVjBmIiCeB_SzVLxBaG{MbEwF|SxPjIhQrR`GrFnUyWlLvFiVvO_AgQnG]nNiH}FoJsEyRbChRdFjT_RhLeAjSxF|VqNjRjGtR{LxIvSbGfP_ChWhBkIu@zFwMvOfUuGkSvH~PtMfGxTlLbK`DeNnD}GqVzJnEoB_F_QrLp^xJtU`WzV{TiFgIzK{FkDhHqBfQcPqOsA_PsE}HCkFhD_RfJhIbBhKeSsTuN`O[xApTvObWnS_NkUtGqApMnTrRqPRkF{P~EiLnHiRfEbUkCdL|MxFoBxWdGv@~B_IhCjHxUfD`JdAhL|WpBRtRkDdFcF}OdKbHgFsWtWdRbGhRxNQoKjUEpVzDpDgNbIrRmKyG_VbNaPyScLB{VdCaTsElNzEiTqMcOvNfUwSyFcNmA}TyRiFbOoGcVgFkJ~V{QkKoSuQiRcOhIpR`VjUnOwN|@hQ\\{BuIxTcNxVaN_HqQjHiEbGxWeCpS{UeFgHbRePsGxSuUcUiDzGfS`G~HsTkVzJfIiUqOmCqEPbSsDwQrEaW`UmMmNcOhK`SkLrNxBvGuOqUiRpDwMiJnOfWyDbTaExF_QtQgRbJeQiElEiS_GvEuCyCyCaWlPcIfK`DpRgD|VnEiCbSkFwBxFFrJpJfSeKfR|NyUoGfG~@pOqLkNoFbFxP_St@fIyEaEElVzMxWmEqQyB]tDoT~Ns@~A\\xChPxB|WfC_VjBMjPnKsSfWiUnExGd@zSyKdS|@kAiVlF|T`FnQvTiPvEsNnN`H~F{AuFxCzKmWb@kAdVuVkNQmIcI~J_TzRzTyTg@yBiMcVdOeOtEaEzTeIzObMeDo@`B~E~DtGgUgUwOjG]}OvHvD{DsIwPEjPhMcOtMfSvJ_FyEeI|I}BvBqVwBiAbO_ItKlHfRzLbBqIdRrCvHl@nGmJbKvV}Uk@Nm@uUoGpJ\\vFjBcV`T{EfFwJ~@~O}QeFyGgNdJbR");
    var ok = m.route == null;
    m.decodeStep();
    m.decodeStep();
    ok = ok && m.route == null;
    m.decodeStep();
    var r = m.route;
    if (!ok || r == null || r.size() != 992) {
        return false;
    }
    var h = 0;
    for (var k = 0; k < r.size(); k++) {
        h ^= r[k] + k;
    }
    return h == 8601 && r[0] == 3885522 && r[1] == -9480210 && r[990] == 3878112 && r[991] == -9484468;
}

(:test)
function testLine(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    var ok = splitLine("150|555|42|150 m", 5) == null;
    ok = ok && T.same(splitLine("150|555|42|150 m|Arrive 10:01|Turn right onto Café Road", 5), ["150", "555", "42", "150 m", "Arrive 10:01", "Turn right onto Café Road"]);
    ok = ok && T.same(splitLine("-1|-1234567|0|||Exit | left", 5), ["-1", "-1234567", "0", "", "", "Exit | left"]);
    ok = ok && T.same(splitLine("2300|2147483647|1073741823|2.3 km|12 min|", 5), ["2300", "2147483647", "1073741823", "2.3 km", "12 min", ""]);
    return ok;
}

(:test)
function testLiveDist(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    m.distText = "350 m";
    m.distMeters = 350;
    var ok = m.liveDistText(320).equals("320 m") && m.liveDistText(350).equals("350 m");
    m.distText = "1.2 km";
    m.distMeters = 1200;
    ok = ok && m.liveDistText(1100).equals("1.2 km");
    m.distText = "330 ft";   // feet count in fifties
    m.distMeters = 100;
    ok = ok && m.liveDistText(50).equals("150 ft");
    return ok;
}

// A watch that has been on for 30 days, and one whose counter jumps from the highest number to the lowest meanwhile.
(:test)
function testClockAfterWeeks(logger as Test.Logger) as Boolean {
    var day30 = -1702967296;
    var top = 2147483647;
    return clockAt(day30, day30) == CLOCK_FROM && clockAt(day30 + 5000, day30) == CLOCK_FROM + 5000
        && clockAt(top + 1, top) == CLOCK_FROM + 1 && clockAt(top + 60000, top - 1000) == CLOCK_FROM + 61000
        && clock() >= CLOCK_FROM && clock() < CLOCK_FROM + 3600000;
}

// C1: the phone stops answering. The turn is live, then marked old, then the session ends; NavMap stays open.
(:test)
function testPhoneGoesQuiet(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    var ok = m.ageState(true, 24999) == NAV_LIVE && m.ageState(true, 25000) == NAV_STALE
        && m.ageState(true, 179999) == NAV_STALE && m.ageState(true, 180000) == NAV_LOST
        && m.ageState(false, 599999) == NAV_WAITING && m.ageState(false, 600000) == NAV_QUIT;
    m.onPhoneMessage(T.turn(800, "Turn right"));
    var now = clock();
    ok = ok && m.navActive && !m.stale(now + 5000);
    ok = ok && !m.checkAge(now + 30000) && m.navActive && m.stale(now + 30000);
    // An answer makes it live again.
    m.onPhoneMessage(T.turn(700, "Turn right"));
    now = clock();
    ok = ok && !m.stale(now + 5000);
    ok = ok && !m.checkAge(now + 181000) && !m.navActive && m.endAt == null && !m.stale(now + 181000);
    ok = ok && !m.checkAge(now + 500000) && m.checkAge(now + 601000);
    return ok;
}

// C2: the next turn reads the same as the one just taken. It must start fresh: no "turn now" banner, buzzes again.
(:test)
function testSameTurnAgain(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    var ok = m.jumpedUp(20, 400) && m.jumpedUp(80, 120) && !m.jumpedUp(20, 45) && !m.jumpedUp(500, 560)
        && !m.jumpedUp(400, 20) && !m.jumpedUp(-1, 400);
    m.onPhoneMessage(T.turn(20, "Turn right"));
    ok = ok && m.turnNow;
    m.onPhoneMessage(T.turn(25, "Turn right"));
    ok = ok && m.turnNow;
    m.onPhoneMessage(T.turn(400, "Turn right"));
    ok = ok && !m.turnNow;
    m.onPhoneMessage(T.turn(12, "Turn right"));
    return ok && m.turnNow;
}

// C4: "idle" while a turn is showing is a missed "end". Without a turn it changes nothing.
(:test)
function testIdleEnds(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    m.onPhoneMessage({"t" => "idle"});
    var ok = m.endAt == null && !m.navActive;
    m.onPhoneMessage(T.turn(800, "Turn right"));
    m.onPhoneMessage({"t" => "idle"});
    ok = ok && !m.navActive && m.endAt != null && m.endText.equals("Navigation ended") && m.routeVersion == 0;
    m.onPhoneMessage(T.turn(800, "Turn right"));
    m.onPhoneMessage({"t" => "end", "ar" => true});
    return ok && !m.navActive && m.endText.equals("Arrived");
}

// A3: NavBridge's demo ride ("sim":1, in both forms of the answer) shows as a turn but doesn't start the trial.
(:test)
function testDemoRide(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    var demo = T.turn(800, "Turn right");
    demo["sim"] = 1;
    m.onPhoneMessage(demo);
    var ok = m.navActive && !m.realNav;
    m.onPhoneMessage({"t" => "nav", "dm" => 700, "d" => "700 m", "i" => "Turn right", "sim" => 1});
    ok = ok && m.distMeters == 700 && !m.realNav;
    // A real navigation taking over from the demo does.
    m.onPhoneMessage(T.turn(600, "Turn right"));
    return ok && m.realNav;
}

// C6: an answer to a poll NavLink has given up on is dropped; the one it waits for is taken.
(:test)
function testLateAnswer(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    var link = new NavLink(m);
    link.onAnswer(7, 200, T.turn(800, "Turn right") as Dictionary);
    var ok = !m.navActive;
    link.onAnswer(0, 200, T.turn(800, "Turn right") as Dictionary);
    return ok && m.navActive;
}

// C5: the map picture is always larger than the screen, on every screen size and after stepping down.
(:test)
function testMapSize(logger as Test.Logger) as Boolean {
    var v = new MapView(new NavModel());
    var ok = v.mapSize(195, 0) == 280 && v.mapSize(227, 0) == 326;
    var halves = [180, 195, 208, 227];
    for (var i = 0; i < halves.size(); i++) {
        var h = halves[i];
        ok = ok && v.mapSize(h, 2) >= h + h / 10 && v.mapSize(h, 1) > v.mapSize(h, 2) && v.mapSize(h, 0) > v.mapSize(h, 1);
    }
    return ok;
}

// A real trip from the cloud bridge (its test/fixtures/city.json: 10.6 km across Bengaluru, starting with a U-turn).
(:test)
module City {
    function data() as Dictionary {
        return {"t" => "trip", "rv" => 5, "m0" => 0, "tol" => 2, "end" => 1,
            "P" => "ioenA}qmxMdDArBXKZuA[iACwFToA?qIQ}@K_@KWBOQBSIc@e@uFs@_FUmC@}BVyJFuHZwEHgD\\_Bd@wAdAqBzDmGnDuGjJ{NASDKRMR@PP?Vh@XxElAvANzAE``@qCb@Gl@[BkCCi@Te@`By@lC}@`EeBT?xDj@fFj@dAw@Xi@^sCH{CZcCA]d@qEFkA@eBQiBe@eAXa@DQz@yK`BmJr@wBfA_CpDuGPSnBeIlAmCjAyAf@cAlAyEBQdJlAlD\\zLt@rFNZ?n@KlD{@|E}AnASfK}BtDs@rBYt@S`HmAdGmAbCq@rJiEzEkBz[yNcJoUO}@GiB@i@WwBWa@yA}Ak@YaB_@`A{Bh@w@fAaCjB_Dz@kB~GqM]QoAcAa@g@NSFH",
            "S" => ["2|UTURN_RIGHT|1157|159|26|Make a U-turn",
                "10|ROUNDABOUT_LEFT|1076|534|82|2nd exit: Sheshadri Rd",
                "15|TURN_RIGHT|1047|195|28|Take the flyover",
                "17|SLIGHT_RIGHT|1033|203|14|Sheshadri Rd",
                "28|ROUNDABOUT_LEFT|929|1534|103|3rd exit: Nrupathunga Rd",
                "41|ROUNDABOUT_LEFT|839|973|90|1st exit: Kasturba Rd",
                "43|SLIGHT_RIGHT|824|99|15|Devanga Hostel Rd",
                "50|MERGE|748|545|77|Mission Rd",
                "55|SLIGHT_LEFT|710|317|38|After Corporation Bank",
                "61|TURN_RIGHT|664|331|46|Langford Rd",
                "74|TURN_RIGHT|472|1322|192|Hosur Rd",
                "94|TURN_LEFT|199|2805|273|20th Main Rd",
                "103|TURN_RIGHT|101|801|98|After SBM Toilet",
                "109|TURN_LEFT|31|669|70|After Lords & Kings Eyecare & Eyelounge",
                "112|UTURN_RIGHT|15|106|16|U-turn at 8th Main Rd",
                "114|ARRIVE|0|21|15|Forum"],
            "A" => {"UTURN_RIGHT" => "B?@@QY@@O[@@M]@@L^@@K_@@J`A@Ia@AHSWb@AHQYbAAGPZcNAGO[c@AGORl@AGOSk@AGOTj@AGOUi@AGOVh@AGOWg@AGOXf@AGOYe@AGOZd@AGO[c@AGO\\b@AGO]a@AGO^`C@GO@@HN", "ROUNDABOUT_LEFT" => "J?@ALMZ\\@AKMV`@AJMTb@AIMSc@BHMRW_d@BGMQUae@BFMPTbf@BEMPScf@BDMOScg@ACRdg@ABSdg@AATdgAA@Tdh@AATdg@ABTdg@ACUdg@ADVcg@AEWcf@AFXbf@BGMN]ae@BHMO^_d@AIMOc@AJMPb@AKMQ`@ALMS_@@T_I@W_", "TURN_RIGHT" => "H?@@^_@@^`@@^a@@^b@@^c@@^d@@^e@@^f@@^g@@Kh@@Ji@@IjA@Ik@@Ij@@Ii@@Ih@AIQ^g@AIQ^f@AIQ^e@AIQ^d@AIQ^c@AIQ^b@AIQ^a@AIQ^`@AIQ^_K@IQ@@JP", "SLIGHT_RIGHT" => "E?@@Tg@@Ug@@Vg@@Wg@@Xg@@YgA@Zg@@Yg@@Xg@@Wg@@Vg@@Ug@AT_ag@AS^bg@AR]cg@AQ\\dg@AP[eg@AOZfg@@NY@@MX@@LW@@LV@@LUP@LT@@MS", "MERGE" => "C?@@VX@@UY@@TZ@@S[@@R\\@@Q]@@P^@@O_@@N`@@Ma@@Lb@@Kc@@JdK@S[@@R[A@Q[@@P[@@O\\@@N]@AMXY]@AMWZ^@ALV[_@AKU\\`@AJU]a@AIT]a@AIS^b@AHR_c@AGQ`d@AGQae@AGPae@AGObd@@HN", "SLIGHT_LEFT" => "E?@@GZ@@GY@@GX@@GW@@GV@@GUA@GT@@GU@@GV@@GW@@GX@@GY@AGMOZ@AGLP[@AGKQ\\@AGJR]@AGIS^@AGHT_@@U`@@Va@@Wb@@Xb@@YbP@Zb@@[a", "TURN_LEFT" => "H?@@OP@@NP@@MP@@LP@@KP@@JP@@IP@@HP@@GP@@Fc@@Ed@@DeA@Ce@@De@@Ee@@Fe@AGP]e@AHP]e@AIP]e@AJP]e@AKP]e@ALP]e@AMP]e@ANP]e@AOP]eK@]e@@^d", "ARRIVE" => "C?@@S[@@Q]@@O_@@N`@@MaA@Lb@@Kc@AKUYcAAJS[dCAJR\\dAAJS[d@AKUYc@@KcA@Lb@@Ma@@N`A@O_A@P^B@Q]A@R\\A@S[A@TZA@UYA@VXC?"}};
    }
}

(:test)
module Ride {
    var speed as Float = 10.0;

    // Rides the trip's own line at this speed, a fix a second, each up to 8 m off. Every turn must come up in order, count
    // down to nothing, and give way to the next one as soon as it is passed.
    function along(m as NavModel, logger as Test.Logger) as Array<String> {
        var tr = m.trip as Trip;
        var r = tr.line as Array<Number>;
        var seen = [tr.text] as Array<String>;
        var last = tr.turn;
        var before = 0;
        var c = Math.cos(r[0] * Math.PI / 18000000.0).toFloat();
        var carry = 0.0;
        var n = 0;
        for (var i = 0; i + 3 < r.size(); i += 2) {
            var dx = (r[i + 3] - r[i + 1]) * c * 1.1132;
            var dy = (r[i + 2] - r[i]) * 1.1132;
            var len = Math.sqrt(dx * dx + dy * dy).toFloat();
            var heading = Math.atan2(dx, dy).toFloat();
            var d = carry;
            while (d < len) {
                n++;
                var off = ((n * 37) % 15) - 7;
                var la = r[i] + (r[i + 2] - r[i]) * d / len + off;
                var lo = r[i + 1] + (r[i + 3] - r[i + 1]) * d / len - off;
                var state = tr.step(la.toNumber(), lo.toNumber(), speed, heading, 1000);
                if (state == TRIP_OFF) {
                    logger.debug("off the line at fix " + n);
                    seen.add("OFF");
                    return seen;
                }
                if (tr.turn != last) {
                    if (before > 40) {
                        logger.debug("turn " + last + " left " + before + " m early");
                        seen.add("EARLY");
                    }
                    last = tr.turn;
                    seen.add(tr.text);
                }
                before = tr.meters;
                if (state == TRIP_DONE) {
                    seen.add("DONE");
                    return seen;
                }
                d += speed;
            }
            carry = d - len;
        }
        return seen;
    }
}

(:test)
function testTripTurnByTurn(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    m.onPhoneMessage(City.data());
    while (m.decoding()) {
        m.decodeStep();
    }
    var tr = m.trip;
    if (tr == null) {
        return false;
    }
    var ok = tr.meters == 0 && !tr.wantsMore() && m.routeVersion == 5;
    ok = ok && m.buildArrowRuns(tr.arrowText()) != null;
    var seen = Ride.along(m, logger);
    var turns = City.data()["S"] as Array<String>;
    logger.debug("saw " + seen);
    ok = ok && seen.size() == turns.size() + 1 && seen[seen.size() - 1].equals("DONE");
    for (var i = 0; ok && i < turns.size(); i++) {
        ok = seen[i].equals((splitLine(turns[i], 5) as Array<String>)[5]);
    }
    return ok;
}

// Off the line, a new route is wanted after 4 fixes, not for one bad one; back on it, no longer.
(:test)
function testTripOffLine(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    m.onPhoneMessage(City.data());
    var tr = m.trip as Trip;
    var r = tr.line as Array<Number>;
    var ok = tr.step(r[0], r[1], 5.0, 3.1, 1000) == TRIP_ON;
    ok = ok && tr.step(r[0] + 200, r[1] - 200, 5.0, 3.1, 1000) == TRIP_ON;
    ok = ok && tr.step(r[0], r[1], 5.0, 3.1, 1000) == TRIP_ON;
    for (var i = 0; i < 3; i++) {
        ok = ok && tr.step(r[0] + 200, r[1] - 200, 5.0, 3.1, 1000) == TRIP_ON;
    }
    ok = ok && tr.step(r[0] + 200, r[1] - 200, 5.0, 3.1, 1000) == TRIP_OFF;
    return ok && tr.step(r[0], r[1], 5.0, 3.1, 1000) == TRIP_ON;
}

// Starting in a yard 100 m from the road is on the way, not lost. Going another 80 m away from it is.
(:test)
function testTripStartsOffRoad(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    m.onPhoneMessage(City.data());
    var tr = m.trip as Trip;
    var r = tr.line as Array<Number>;
    var ok = true;
    for (var i = 0; i < 10; i++) {
        ok = ok && tr.step(r[0] + 90, r[1] - i, 1.5, 3.1, 1000) == TRIP_ON;
    }
    ok = ok && tr.turn == 0 && tr.meters > 100;
    for (var i = 0; i < 3; i++) {
        ok = ok && tr.step(r[0] + 170, r[1], 1.5, 0.0, 1000) == TRIP_ON;
    }
    ok = ok && tr.step(r[0] + 170, r[1], 1.5, 0.0, 1000) == TRIP_OFF;
    // Once on the road, the usual distance counts.
    ok = ok && tr.step(r[0], r[1], 1.5, 3.1, 1000) == TRIP_ON;
    for (var i = 0; i < 3; i++) {
        tr.step(r[0] + 90, r[1], 1.5, 3.1, 1000);
    }
    return ok && tr.step(r[0] + 90, r[1], 1.5, 3.1, 1000) == TRIP_OFF;
}

(:test)
function testTripAnswers(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    m.onPhoneMessage({"t" => "pair", "c" => "482913"});
    var ok = "482913".equals(m.pairCode) && !m.phoneAnswered;
    m.onPhoneMessage({"t" => "err", "i" => "Google found no route"});
    ok = ok && m.pairCode == null && m.phoneAnswered && m.trouble.equals("Google found no route");
    // Half an answer is no trip.
    m.onPhoneMessage({"t" => "trip", "rv" => 5, "P" => "abc"});
    ok = ok && m.trip == null && !m.decoding();
    m.onPhoneMessage(City.data());
    ok = ok && m.trip != null && m.trouble.length() == 0;
    ok = ok && distanceText(4, false).equals("0 m") && distanceText(347, false).equals("350 m") && distanceText(996, false).equals("1.0 km") && distanceText(12400, false).equals("12 km");
    return ok && distanceText(100, true).equals("350 ft") && distanceText(1609, true).equals("1.0 mi");
}

// Who is asked when nobody answers NavBridge's question, as on an iPhone. The code comes from the cloud bridge, so the
// watch must get there within a few seconds of opening.
(:test)
function testAsksTheCloudWhenThePhoneIsSilent(logger as Test.Logger) as Boolean {
    var before = Application.Storage.getValue("via");
    // A watch that NavBridge has answered before: one failure may be Bluetooth waking up, two are not.
    Application.Storage.setValue("via", "phone");
    var link = new NavLink(new NavModel());
    var ok = !link.cloud && !link.viaCloud();
    link.onAnswer(0, -1001, null);
    ok = ok && !link.cloud;
    link.onAnswer(0, -1001, null);
    ok = ok && link.cloud;
    // It brings the code, and with that NavBridge is asked again too: it may only just have been opened.
    var m = new NavModel();
    link = new NavLink(m);
    link.onAnswer(0, 0, null);                    // makeWebRequest() refused by the watch: see NavLink.send
    link.onAnswer(0, 0, null);
    ok = ok && link.cloud && m.pairCode == null;
    link.onAnswer(0, -104, null);
    ok = ok && !link.cloud && link.cloudError == -104 && link.phoneAsleep;
    link.onAnswer(0, -1001, null);
    ok = ok && link.cloud;
    link.onAnswer(0, 200, {"t" => "pair", "c" => "482913"} as Dictionary);
    ok = ok && !link.cloud && link.cloudError == null && "482913".equals(m.pairCode);
    // NavBridge there, then silent for a moment while Google Maps is being opened: not a reason to show a code.
    link = new NavLink(new NavModel());
    link.onAnswer(0, 200, {"t" => "idle"} as Dictionary);
    link.onAnswer(0, -1001, null);
    link.onAnswer(0, -1001, null);
    ok = ok && !link.cloud;
    link.onAnswer(0, -1001, null);
    ok = ok && link.cloud;
    // A NavBridge that refuses this watch is there: it is asked again, and nobody else.
    link = new NavLink(new NavModel());
    for (var i = 0; i < 20; i++) {
        link.onAnswer(0, 403, null);
    }
    ok = ok && !link.cloud && link.refused;
    // A watch nobody has answered yet: the first failure is enough.
    Application.Storage.deleteValue("via");
    if (Keys.mapsKey() == null) {
        link = new NavLink(new NavModel());
        link.onAnswer(0, -1001, null);
        ok = ok && link.cloud;
    }
    if (before instanceof String) {
        Application.Storage.setValue("via", before);
    } else {
        Application.Storage.deleteValue("via");
    }
    return ok;
}

// The watch knows which phone it is on. An iPhone never has a NavBridge; an Android phone may, whoever answered last.
(:test)
function testAsksByPhone(logger as Test.Logger) as Boolean {
    var before = Application.Storage.getValue("via");
    Application.Storage.setValue("via", "phone");
    var m = new NavModel();
    var link = new NavLink(m);
    link.onPhoneOs(null);
    var ok = !link.cloud && !link.onIPhone();
    link.onPhoneOs(2);                            // the answers below are to the next question, 1
    ok = ok && link.cloud && link.onIPhone() && link.awaitsCode();
    for (var i = 0; i < 5; i++) {
        link.onAnswer(1, -300, null);
        ok = ok && link.cloud;
    }
    link.onAnswer(1, 200, {"t" => "pair", "c" => "482913"} as Dictionary);
    ok = ok && link.cloud && "482913".equals(m.pairCode);
    link.onAnswer(1, 200, {"t" => "idle"} as Dictionary);
    ok = ok && link.cloud && link.viaCloud() && !link.awaitsCode() && m.pairCode == null;
    // The same watch, back on the Android phone.
    link = new NavLink(new NavModel());
    ok = ok && link.cloud;
    link.onPhoneOs(1);
    ok = ok && !link.cloud && !link.viaCloud();
    link.onAnswer(1, 200, {"t" => "idle"} as Dictionary);
    ok = ok && !link.cloud && "phone".equals(Application.Storage.getValue("via"));
    if (before instanceof String) {
        Application.Storage.setValue("via", before);
    } else {
        Application.Storage.deleteValue("via");
    }
    return ok;
}

(:test)
module Asks {
    // A link to the cloud bridge that got this answer to a question asked at 0.
    function link(m as NavModel, answer as Dictionary) as NavLink {
        var was = Application.Storage.getValue("via");
        Application.Storage.setValue("via", "cloud");
        var link = new NavLink(m);
        if (was == null) {
            Application.Storage.deleteValue("via");
        } else {
            Application.Storage.setValue("via", was as String);
        }
        link.onCloud(200, answer);
        return link;
    }
}

// The iPhone's battery: the watch asks often only after a look at it. On a trip it asks every five minutes, after a look,
// and along with a map picture.
(:test)
function testAsksSeldom(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    var link = Asks.link(m, {"t" => "idle"});
    var t = clock();
    var ok = link.cloudWaitMs(t) == CLOUD_IDLE_MS && link.cloudWaitMs(t + LOOK_MS) == CLOUD_DOZE_MS;
    link.looked(t + 100000);
    ok = ok && link.cloudWaitMs(t + 101000) == CLOUD_IDLE_MS;
    logger.debug("waiting " + ok);

    link = Asks.link(m, City.data());
    ok = ok && m.trip != null && link.cloudParams(CLOUD_TRIP_MS - 1) == null && link.cloudParams(CLOUD_TRIP_MS) != null;
    link.radioIsOn(TRIP_JOIN_MS - 1);
    ok = ok && link.cloudParams(TRIP_JOIN_MS) == null;
    link.radioIsOn(TRIP_JOIN_MS);
    ok = ok && link.cloudParams(TRIP_JOIN_MS) != null;
    // A look too soon after the last question isn't lost, only later.
    link = Asks.link(m, {"t" => "same"});
    link.looked(1000);
    ok = ok && link.cloudParams(TRIP_LOOK_MS - 1) == null && link.cloudParams(TRIP_LOOK_MS) != null;
    logger.debug("on a trip " + ok);

    var waits = [] as Array<Number>;
    for (var i = 0; i < 5; i++) {
        link.onCloud(-104, null);
        waits.add(link.cloudRetryMs());
    }
    logger.debug("no answer: " + waits);
    // On a trip that only wants to know whether there is news, it gives up until the next look.
    ok = ok && m.trip != null && link.cloudParams(TRIP_LOOK_MS - 1) == null;
    link = Asks.link(m, {"t" => "same"});
    link.onCloud(-104, null);
    ok = ok && link.cloudParams(5000) != null;
    return ok && waits[0] == 5000 && waits[1] == 10000 && waits[2] == 20000 && waits[4] == 40000;
}

// Another place shared on the way: the cloud bridge asks where we are, which a trip never tells it, and gets it at once.
(:test)
function testAnotherPlace(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    m.lat = 12.9767d;
    m.lon = 77.5713d;
    var link = Asks.link(m, City.data());
    var p = link.cloudParams(CLOUD_TRIP_MS);
    var ok = p != null && !p.hasKey("la");
    link.onCloud(200, {"t" => "fix", "i" => "Place received"});
    p = link.cloudParams(2000);
    ok = ok && m.trip != null && p != null && p.hasKey("la");
    m.lat = null;
    return ok && link.cloudParams(2000) == null && link.cloudParams(CLOUD_DOZE_MS) != null;
}

// The arrows come with the app, not over Bluetooth: the same ones the cloud bridge would send.
(:test)
function testOwnArrows(logger as Test.Logger) as Boolean {
    var data = City.data();
    var sent = data["A"] as Dictionary<String, String>;
    data.remove("A");
    var m = new NavModel();
    m.onPhoneMessage(data);
    var tr = m.trip;
    var own = WatchUi.loadResource(Rez.JsonData.Arrows) as Dictionary;
    var names = sent.keys();
    var ok = tr != null && tr.arrowText().equals(sent["UTURN_RIGHT"]);   // drawn only once there is a position
    for (var i = 0; i < names.size(); i++) {
        ok = ok && (sent[names[i]] as String).equals(own[names[i]]);
    }
    return ok;
}
