import Toybox.Lang;
import Toybox.System;
import Toybox.Test;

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
    var ok = m.splitLine("150|555|42|150 m", 5) == null;
    ok = ok && T.same(m.splitLine("150|555|42|150 m|Arrive 10:01|Turn right onto Café Road", 5), ["150", "555", "42", "150 m", "Arrive 10:01", "Turn right onto Café Road"]);
    ok = ok && T.same(m.splitLine("-1|-1234567|0|||Exit | left", 5), ["-1", "-1234567", "0", "", "", "Exit | left"]);
    ok = ok && T.same(m.splitLine("2300|2147483647|1073741823|2.3 km|12 min|", 5), ["2300", "2147483647", "1073741823", "2.3 km", "12 min", ""]);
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

// C1: the phone stops answering. The turn is live, then marked old, then the session ends; NavMap stays open.
(:test)
function testPhoneGoesQuiet(logger as Test.Logger) as Boolean {
    var m = new NavModel();
    var ok = m.ageState(true, 24999) == NAV_LIVE && m.ageState(true, 25000) == NAV_STALE
        && m.ageState(true, 179999) == NAV_STALE && m.ageState(true, 180000) == NAV_LOST
        && m.ageState(false, 599999) == NAV_WAITING && m.ageState(false, 600000) == NAV_QUIT;
    m.onPhoneMessage(T.turn(800, "Turn right"));
    var now = System.getTimer();
    ok = ok && m.navActive && !m.stale(now + 5000);
    ok = ok && !m.checkAge(now + 30000) && m.navActive && m.stale(now + 30000);
    // An answer makes it live again.
    m.onPhoneMessage(T.turn(700, "Turn right"));
    now = System.getTimer();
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
