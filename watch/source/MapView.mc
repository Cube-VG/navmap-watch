import Toybox.Communications;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// Day style for reading in sunlight. Google draws only roads, water and road names; the land comes out
// transparent and the watch fills it with MAP_GROUND. The picture is reduced to MAP_PALETTE before it's
// sent, and fewer colours make a smaller picture; road edges on transparent land are also clean steps
// instead of blended greys, which pack smaller. On 14 maps in 7 cities each was smaller than v0.8's three
// greys, 7% fewer Bluetooth bytes in all, and about half of v0.5's 15 colours.
// Minor roads and water share a blue-grey, main roads and names are dark slate with a thin blue-grey
// outline. Area names, POIs and transit are off.
const MAP_STYLE =
    "style=element:geometry%7Cvisibility:off" +
    "&style=feature:poi%7Cvisibility:off" +
    "&style=feature:transit%7Cvisibility:off" +
    "&style=feature:administrative%7Cvisibility:off" +
    "&style=feature:road%7Celement:labels.icons%7Cvisibility:off" +
    "&style=element:labels.text.fill%7Ccolor:0x3d4654" +
    "&style=element:labels.text.stroke%7Ccolor:0x9fb3c9%7Cweight:2" +
    "&style=feature:road%7Celement:geometry%7Cvisibility:on%7Ccolor:0x9fb3c9" +
    "&style=feature:road.arterial%7Celement:geometry%7Ccolor:0x3d4654" +
    "&style=feature:road.highway%7Celement:geometry%7Ccolor:0x3d4654" +
    "&style=feature:water%7Celement:geometry%7Cvisibility:on%7Ccolor:0x9fb3c9";

const MAP_PALETTE = [0x9fb3c9, 0x3d4654];
const MAP_GROUND = 0xf6f3ec;   // warm paper, drawn by the watch under the transparent land

const ROUTE_BLUE = 0x1a73e8;   // Google Maps route blue, strong on a light map
const ROUTE_EDGE = 0x0b4fb3;   // its darker edge, which keeps the line clear of the dark roads
const RUN_START = -99999;      // marks the start of a run of points in drawRoute
const REQUEST_TIMEOUT_MS = 30000;
const CREDITS_MS = 6000;       // how long the map's own credit strip stays up (drawCredits)
const STRIP = 48;              // the bottom rows of a map picture, where Google puts its logo and data credit

// One map download. Each request gets its own callback object, so a reply that arrives after it
// timed out is recognised and dropped instead of being drawn in the wrong place.
class ImageReq {
    var id as Number;
    var lat as Double;
    var lon as Double;
    var zoom as Number;
    private var _view as MapView;

    function initialize(view as MapView, id as Number, lat as Double, lon as Double, zoom as Number) {
        _view = view;
        self.id = id;
        self.lat = lat;
        self.lon = lon;
        self.zoom = zoom;
    }

    function onImage(code as Number, data as WatchUi.BitmapResource or Graphics.BitmapReference or Null) as Void {
        _view.onImage(self, code, data);
    }
}

// The one screen: the map around you, turned so the way you face is up, with Google Maps' next turn on top.
class MapView extends WatchUi.View {
    private var _m as NavModel;
    // Draws the next step of a turn (NavModel.turnFramesLeft) TURN_MS after the last frame.
    private var _turnTimer as Timer.Timer;
    private var _turnPending as Boolean = false;
    private const TURN_MS = 200;

    // Current map image and where it was taken
    private var _img as WatchUi.BitmapResource or Graphics.BitmapReference or Null = null;
    private var _imgLat as Double = 0.0d;
    private var _imgLon as Double = 0.0d;
    private var _imgZoom as Number = 16;
    private var _imgHalfW as Number = 280;
    private var _imgHalfH as Number = 280;

    // Request state
    private var _reqId as Number = 0;
    private var _inFlight as Boolean = false;
    private var _reqStart as Number = 0;
    private var _retryAt as Number = 0;
    private var _backoff as Number = 0;
    private var _mapErr as Number? = null;   // code of the last failed map picture; null once one arrives
    // How far the map picture reaches past the screen's edge, in percent of the half-width: full size, and two
    // steps down for a picture that was too large (see mapSize). The last still leaves a tenth, so a picture
    // always covers the screen and the next isn't asked for the moment it arrives.
    private const MARGINS = [44, 23, 10];
    private var _sizeIdx as Number = 0;
    private var _sizeAt as Number = 0;       // System.getTimer() when _sizeIdx last changed
    private const SIZE_UP_MS = 300000;       // this long after a step down, a good picture tries a step up again
    private var _fetchSecs as Float = 6.0;
    private var _lastImageAt as Number = 0;

    // Zoom follows speed only; there are no zoom buttons.
    private var _autoZoom as Number = 16;

    // The map turns so the way we face is up: _rot is that angle (radians clockwise from north), 0 for north up.
    private var _rot as Float = 0.0;
    private var _rc as Float = 1.0;
    private var _rs as Float = 0.0;
    // Only bitmaps in the screen's own colour format can be drawn turned, and the map comes 2-bit, so the
    // part of it on screen is copied into this first: a square around the circle the screen shows.
    private const BUF = 392;
    private var _buf as Graphics.BufferedBitmapReference? = null;
    // The whole map picture in screen colours, made once when it arrives, so a frame turns it straight onto
    // the screen instead of first clearing that square and copying the 2-bit map into it (two full-screen
    // passes a frame). Null when the graphics pool has no room for it: then the square is used as before.
    private var _full as Graphics.BufferedBitmapReference? = null;
    private var _fullFailed as Boolean = false;

    // The next turn's words fitted to the banner, worked out again only when they change.
    private var _instrFor as String = "";
    private var _instrFit as String = "";

    // Where we are along the route line, so only the part ahead is drawn (see routeProgress).
    private const CUT_AHEAD = 40;     // segments searched on from last time
    private const CUT_FAR = 50.0;     // 1e-5 degrees (~55 m): further than this from it, search the whole line
    private var _cutRoute as Array<Number>? = null;
    private var _cutAt as Number = -1;
    private var _sAt as Number = 0;   // nearestSegment's answer: segment, how far along it, distance squared
    private var _sT as Float = 0.0;
    private var _sD2 as Float = -1.0;

    // Until when the credit strip shows (System.getTimer())
    private var _creditsUntil as Number = 0;
    private var _attrX as Number = 0;
    private var _attrY as Number = 0;
    private var _attrW as Number = 0;
    private var _attrH as Number = 0;

    // Screen geometry: scales dynamically with the watch display (360px on FR265s, 390px on FR165/Venu3s/Vivoactive5, 416px on FR265, 454px on FR965/Venu3).
    private var SCREEN as Number = 390;
    private var HALF as Number = 195;
    private var MARK_Y as Number = 255;
    private var ATTR_CY as Number = 352;

    function onLayout(dc as Graphics.Dc) as Void {
        updateDimensions(dc.getWidth(), dc.getHeight());
    }

    private function updateDimensions(w as Number, h as Number) as Void {
        SCREEN = w;
        HALF = w / 2;
        MARK_Y = HALF + (w * 60 / 390);
        ATTR_CY = w * 352 / 390;
    }

    function initialize(model as NavModel) {
        View.initialize();
        _m = model;
        _turnTimer = new Timer.Timer();
    }

    function onShow() as Void {
        getApp().askedAt = null;   // back from "Exit NavMap?", however it went
    }

    function onHide() as Void {
        _turnTimer.stop();
        _turnPending = false;
    }

    function onTurnFrame() as Void {
        _turnPending = false;
        WatchUi.requestUpdate();
    }

    private function desiredZoom() as Number {
        var kmh = _m.speed * 3.6;
        // Hysteresis: only change band when clearly past the threshold.
        if (_autoZoom >= 16 && kmh > 30) { _autoZoom = 15; }
        else if (_autoZoom == 15 && kmh < 22) { _autoZoom = 16; }
        else if (_autoZoom == 15 && kmh > 65) { _autoZoom = 14; }
        else if (_autoZoom <= 14 && kmh < 52) { _autoZoom = 15; }
        _m.zoom = _autoZoom;
        return _autoZoom;
    }

    // ---- map fetching ----------------------------------------------------

    // Image pixels per degree of longitude at zoom z with scale=2.
    private function pxPerDeg(z as Number) as Double {
        return 256.0d * (1 << z) * 2.0d / 360.0d;
    }

    // Offset in image pixels of (lat, lon) from the point (cLat, cLon).
    private function offsetPx(lat as Double, lon as Double, cLat as Double, cLon as Double, z as Number) as [Double, Double] {
        var k = pxPerDeg(z);
        var dx = (lon - cLon) * k;
        var dy = -(lat - cLat) * k / Math.cos(cLat * Math.PI / 180.0d);
        return [dx, dy];
    }

    function maybeFetch() as Void {
        var now = System.getTimer();
        if (_inFlight) {
            // A reply that never comes would otherwise freeze the map for good. It isn't cancelled
            // (that would cancel NavLink's request too); if it still arrives, its old id drops it.
            if (now - _reqStart < REQUEST_TIMEOUT_MS) {
                return;
            }
            _inFlight = false;
            _reqId++;
            retryLater();
        }
        var lat = _m.lat;
        var lon = _m.lon;
        var key = Keys.mapsKey();
        if (key == null) {
            // NavBridge hasn't handed over the key, or took it back when the user withdrew consent: no map at
            // all, not even the last one.
            _img = null;
            _full = null;
            return;
        }
        if (lat == null || lon == null || now < _retryAt || !System.getDeviceSettings().phoneConnected) {
            return;
        }
        // While the screen is dimmed nobody is looking (AMOLED burn-in rules show only turn text, no map):
        // do not fetch map pictures over phone cellular data to save phone battery.
        if (isLowPower() && _img != null) {
            return;
        }
        var z = desiredZoom();
        var need = false;
        var margin = (_imgHalfW < _imgHalfH ? _imgHalfW : _imgHalfH) - HALF;
        if (_img == null || z != _imgZoom) {
            // Slowed down, as at every traffic light: the last picture still covers the screen, only coarser.
            need = _img == null || z != _imgZoom + 1 || now - _lastImageAt >= 25000;
        } else {
            var off = offsetPx(lat, lon, _imgLat, _imgLon, _imgZoom);
            // The screen's centre shows the map MARK_Y - HALF pixels ahead of us: that is what must stay covered.
            if (_rot != 0.0) {
                off[0] += Math.sin(_rot) * (MARK_Y - HALF);
                off[1] -= Math.cos(_rot) * (MARK_Y - HALF);
            }
            var mpp = 40075016.686d * Math.cos(_imgLat * Math.PI / 180.0d) / (256.0d * (1 << _imgZoom) * 2.0d);
            // Where will we be by the time a new image could arrive?
            var adv = _m.speed * (_fetchSecs + 3.0) / mpp;
            var fx = off[0] + Math.sin(_m.heading) * adv;
            var fy = off[1] - Math.cos(_m.heading) * adv;
            var nowOut = off[0].abs() > margin || off[1].abs() > margin;
            var soonOut = fx.abs() > margin || fy.abs() > margin;
            // Near a turn keep Bluetooth free for the turn message unless the map no longer covers us.
            var nearTurn = _m.navActive && _m.distMeters >= 0 && _m.distMeters < 150;
            need = nowOut || (soonOut && !nearTurn);
            if (!nowOut && now - _lastImageAt < 25000) {
                need = false;
            }
        }
        if (!need) {
            return;
        }
        // Centre the new image ahead of us so it lasts longer.
        var size = mapSize(HALF, _sizeIdx);
        var mppNew = 40075016.686d * Math.cos(lat * Math.PI / 180.0d) / (256.0d * (1 << z) * 2.0d);
        var leadPx = _m.speed * (_fetchSecs + 3.0) / mppNew;
        var maxLead = (size - HALF) * 0.6;   // size is also the image half-width in pixels
        if (leadPx > maxLead) { leadPx = maxLead; }
        var leadM = leadPx * mppNew;
        var cLat = lat + leadM * Math.cos(_m.heading) / 111320.0d;
        var cLon = lon + leadM * Math.sin(_m.heading) / (111320.0d * Math.cos(lat * Math.PI / 180.0d));

        var url = "https://maps.googleapis.com/maps/api/staticmap?center=" +
            cLat.format("%.6f") + "," + cLon.format("%.6f") +
            "&zoom=" + z + "&size=" + size + "x" + size + "&scale=2&maptype=roadmap&" + MAP_STYLE +
            "&key=" + key;
        var opts = {
            :maxWidth => size * 2,
            :maxHeight => size * 2,
            :palette => MAP_PALETTE,
            :packingFormat => Communications.PACKING_FORMAT_PNG,
            :dithering => Communications.IMAGE_DITHERING_NONE
        };
        _reqId++;
        var req = new ImageReq(self, _reqId, cLat, cLon, z);
        _inFlight = true;
        _reqStart = now;
        try {
            Communications.makeImageRequest(url, null, opts, req.method(:onImage));
        } catch (e) {
            _inFlight = false;
            retryLater();
        }
    }

    // After a failure wait 5 s, then 10, 20, up to 60 s, so a bad key or no internet doesn't flood Bluetooth.
    private function retryLater() as Void {
        _backoff = _backoff == 0 ? 5000 : (_backoff * 2 > 60000 ? 60000 : _backoff * 2);
        _retryAt = System.getTimer() + _backoff;
    }

    function onImage(req as ImageReq, code as Number, data as WatchUi.BitmapResource or Graphics.BitmapReference or Null) as Void {
        if (req.id != _reqId) {
            return;   // timed out; a newer request owns the map now
        }
        _inFlight = false;
        var secs = (System.getTimer() - _reqStart) / 1000.0;
        System.println("map " + code + " z" + req.zoom + " " + secs.format("%.1f") + "s");
        if (code == 200 && data != null) {
            _fetchSecs = _fetchSecs * 0.5 + secs * 0.5;
            _lastImageAt = System.getTimer();
            if (_sizeIdx > 0 && _lastImageAt - _sizeAt > SIZE_UP_MS) {
                _sizeIdx--;
                _sizeAt = _lastImageAt;
            }
            try {
                var bmp = data as WatchUi.BitmapResource or Graphics.BitmapReference;
                // Pin the image so the graphics pool can't purge it; keep the reference if that fails.
                if (data instanceof Graphics.BitmapReference) {
                    var got = data.get();
                    if (got instanceof WatchUi.BitmapResource) {
                        bmp = got;
                    }
                }
                var w = bmp.getWidth();
                var h = bmp.getHeight();
                var first = _img == null;
                _img = null;   // let the old map go before keeping the new one
                _full = null;
                _fullFailed = false;
                _img = bmp;
                if (first) {
                    getApp().redraw(true);   // "Loading map" gives way to the map at once
                }
                _imgHalfW = w / 2;
                _imgHalfH = h / 2;
                _imgLat = req.lat;
                _imgLon = req.lon;
                _imgZoom = req.zoom;
                _backoff = 0;
                _retryAt = 0;
                _mapErr = null;
                getApp().mapErr = null;
                getApp().link.radioIsOn(_lastImageAt);
            } catch (e) {
                stepDown();
                retryLater();
            }
            // The zoom may have changed while this one was downloading.
            if (_imgZoom != desiredZoom()) {
                maybeFetch();
            }
        } else {
            _mapErr = code;
            getApp().mapErr = code;
            // Too large for the transfer or memory: step down to a smaller image.
            if (code == -402 || code == -403 || code == -1006) {
                stepDown();
            }
            retryLater();
        }
        getApp().redraw(false);
    }

    private function stepDown() as Void {
        if (_sizeIdx < MARGINS.size() - 1) {
            _sizeIdx++;
        }
        _sizeAt = System.getTimer();
    }

    // Half the map picture's width in pixels, which is also its size in Static Maps points (it comes at scale=2):
    // the screen's half-width and a margin. 280, 239, 214 on a 390 px screen; 326, 279, 249 on a 454 px one.
    function mapSize(half as Number, idx as Number) as Number {
        return half + half * MARGINS[idx] / 100;
    }

    // ---- drawing ------------------------------------------------------------

    // Dimmed, or off: with "always on" switched off in the watch's settings the screen goes dark instead.
    private function isLowPower() as Boolean {
        return !screenOn();
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        if (dc.getWidth() != SCREEN) {
            updateDimensions(dc.getWidth(), dc.getHeight());
        }
        var t0 = perfStart();
        // Dimmed (always-on) screen: AMOLED burn-in rules allow only a few lit pixels, so no map.
        if (isLowPower()) {
            dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
            dc.clear();
            drawLowPower(dc);
            return;
        }

        var code = _m.pairCode;
        if (code != null && !_m.navActive) {
            drawPairing(dc, code);
            return;
        }

        var lat = _m.lat;
        var lon = _m.lon;
        var img = _img;
        var onMap = false;
        // Without a map picture (the phone has no internet, or the first one is on its way) the route line is
        // still drawn, on the bare ground.
        if (lat != null && lon != null && (img != null || _m.route != null)) {
            onMap = true;
            var z = desiredZoom();
            // Turned here, with the position this frame shows, rather than up to a second earlier.
            _m.updateMapHeading();
            _rot = (dc has :drawBitmap2) ? _m.mapHeading : 0.0;
            _rc = Math.cos(_rot).toFloat();
            _rs = Math.sin(_rot).toFloat();
            // A big turn has steps left: draw the next one shortly, well before the next fix.
            if ((dc has :drawBitmap2) && _m.turnFramesLeft > 0 && !_turnPending) {
                _turnPending = true;
                _turnTimer.start(method(:onTurnFrame), TURN_MS, false);
            }
            // Ground under the transparent land, and wherever the picture doesn't reach.
            dc.setColor(MAP_GROUND, MAP_GROUND);
            dc.clear();
            if (img != null) {
                drawMap(dc, img, lat, lon, z);
            }
            perfMark(t0, 0);
            drawRoute(dc, lat, lon, z);
            perfMark(t0, 1);
            drawAttribution(dc);
            if (img == null && !_m.navActive) {
                var err = _mapErr;
                if (Keys.mapsKey() != null) {
                    var msg = err == null ? "Loading map" : ((err == 401 || err == 403) ? (getApp().link.viaCloud() ? "Google refused the Maps key" : "Map key issue — open NavBridge") : "Map unavailable (" + err + ")");
                    drawPill(dc, SCREEN * 160 / 390, msg, Graphics.FONT_XTINY);
                } else if (getApp().link.refused) {
                    drawPill(dc, SCREEN * 160 / 390, "Open NavBridge to pair", Graphics.FONT_XTINY);
                }
            }
        } else {
            dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
            dc.clear();
            dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
            dc.drawText(HALF, HALF + (SCREEN * 50 / 390), Graphics.FONT_SMALL, lat == null ? "Waiting for GPS" : "Ready to navigate",
                Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
        drawMarker(dc, onMap);

        if (_m.navActive) {
            drawBanner(dc);
            if (_m.stale(System.getTimer())) {
                drawPill(dc, SCREEN * 292 / 390, staleText(), Graphics.FONT_XTINY);
            } else if (_m.eta.length() > 0) {
                drawPill(dc, SCREEN * 318 / 390, _m.eta, Graphics.FONT_TINY);
            }
        } else if (_m.endAt != null) {
            drawPill(dc, SCREEN * 70 / 390, _m.endText, Graphics.FONT_TINY);
        } else {
            // Higher than the ETA: the screen is wider there, and "NavBridge not answering" is long.
            drawPill(dc, SCREEN * 292 / 390, waitingText(), Graphics.FONT_XTINY);
            if (!onMap) {
                var os = NavLink.phoneOs();
                dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
                dc.drawText(HALF, SCREEN * 96 / 390, Graphics.FONT_XTINY, "NavMap " + VERSION + (os == 2 ? ", iPhone" : (os == 1 ? ", Android" : "")),
                    Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            }
        }
        creditsShow(dc);
        perfShow(dc, t0);
    }

    // ---- the attribution label and credit strip ---------------------------------------------

    (:storeOn) private function attributionText() as String {
        return "Google Maps";
    }
    (:storeOff) private function attributionText() as String {
        return "Google";
    }

    function isAttributionTap(x as Number, y as Number) as Boolean {
        return x >= _attrX - 20 && x <= _attrX + _attrW + 20 &&
               y >= _attrY - 20 && y <= _attrY + _attrH + 20;
    }

    // A tap on the label or START shows the credit line for 5 seconds, or hides it on a second press.
    function showCredits() as Void {
        if (_img != null) {
            var now = System.getTimer();
            if (now < _creditsUntil) {
                _creditsUntil = 0;
            } else {
                _creditsUntil = now + CREDITS_MS;
            }
            WatchUi.requestUpdate();
        }
    }

    private function creditsShow(dc as Graphics.Dc) as Void {
        var img = _img;
        if (img == null || System.getTimer() >= _creditsUntil) {
            return;
        }
        var cw = _m.creditW;
        var ch = _m.creditH;
        var cs = _m.creditSplit;
        if (cw <= 0 || ch <= 0) {
            drawCredits(dc, img);
            return;
        }
        var top = 2 * _imgHalfH - ch;
        var srcX = 2 * _imgHalfW - cw;
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        var baseCreditY = ATTR_CY - 6;
        try {
            if (cw <= 260 || cs <= 0) {
                var x = HALF - cw / 2;
                var y = baseCreditY - ch;
                dc.fillRoundedRectangle(x - 6, y - 4, cw + 12, ch + 8, 6);
                dc.setClip(x, y, cw, ch);
                dc.drawBitmap(x - srcX, y - top, img);
            } else {
                var w1 = cs;
                var w2 = cw - cs;
                var maxW = w1 > w2 ? w1 : w2;
                var x1 = HALF - w1 / 2;
                var x2 = HALF - w2 / 2;
                var y1 = baseCreditY - 2 * ch - 4;
                var y2 = baseCreditY - ch;
                dc.fillRoundedRectangle(HALF - maxW / 2 - 6, y1 - 4, maxW + 12, 2 * ch + 12, 6);
                dc.setClip(x1, y1, w1, ch);
                dc.drawBitmap(x1 - srcX, y1 - top, img);
                dc.setClip(x2, y2, w2, ch);
                dc.drawBitmap(x2 - (srcX + cs), y2 - top, img);
            }
        } catch (e) {
            _img = null;
            _full = null;
        }
        dc.clearClip();
    }

    // ---- frame timing (tools/build-watch.sh --perf) ----------------------------------------------------
    // The --perf build shows how long frames take on the watch itself, averaged over 5 s: the map, the route
    // line, the whole frame, and frames a second. Other builds leave all of it out.

    (:perfOff) private function perfStart() as Number { return 0; }
    (:perfOff) private function perfMark(t0 as Number, i as Number) as Void {}
    (:perfOff) private function perfShow(dc as Graphics.Dc, t0 as Number) as Void {}

    (:perfOn) private var _perfLap as Array<Number> = [0, 0];
    (:perfOn) private var _perfSum as Array<Number> = [0, 0, 0];
    (:perfOn) private var _perfN as Number = 0;
    (:perfOn) private var _perfFrom as Number = 0;
    (:perfOn) private var _perfText as String = "timing...";

    (:perfOn) private function perfStart() as Number {
        _perfLap[0] = 0;
        _perfLap[1] = 0;
        return System.getTimer();
    }

    (:perfOn) private function perfMark(t0 as Number, i as Number) as Void {
        _perfLap[i] = System.getTimer() - t0;
    }

    (:perfOn) private function perfShow(dc as Graphics.Dc, t0 as Number) as Void {
        var now = System.getTimer();
        _perfSum[0] += _perfLap[0];
        _perfSum[1] += _perfLap[1] > 0 ? _perfLap[1] - _perfLap[0] : 0;
        _perfSum[2] += now - t0;
        _perfN++;
        if (now - _perfFrom >= 5000) {
            var n = _perfN;
            _perfText = "map " + _perfSum[0] / n + " line " + _perfSum[1] / n + " all " + _perfSum[2] / n +
                " ms  " + (n * 1000.0 / (now - _perfFrom)).format("%.1f") + "/s";
            System.println("perf " + _perfText);
            _perfSum = [0, 0, 0];
            _perfN = 0;
            _perfFrom = now;
        }
        drawPill(dc, 150, _perfText, Graphics.FONT_XTINY);
    }

    // Over a turn the phone has stopped updating: it may already be behind us.
    private function staleText() as String {
        if (_m.trip != null) {
            return "Waiting for GPS";
        }
        return System.getDeviceSettings().phoneConnected ? "Old turn: no answer" : "Old turn: no phone";
    }

    // What NavMap is waiting for when there's no navigation to show.
    private function waitingText() as String {
        if (!System.getDeviceSettings().phoneConnected) {
            return "Phone not connected";
        }
        var link = getApp().link;
        if (link.viaCloud()) {
            if (link.fails >= 3) {
                return link.phoneAsleep ? "Open Garmin Connect" : "No internet on the phone";
            }
            return _m.trouble.length() > 0 ? _m.trouble : "Share a place to start";
        }
        if (_m.consentNeeded) {
            return "Open NavBridge to agree";
        }
        if (link.refused) {
            return "Open NavBridge to pair";
        }
        // The server was asked for a code in vain. The number says why: Toybox.Communications has the list.
        var err = link.cloudError;
        if (err != null) {
            return (err == 0 || link.phoneAsleep ? "Open Garmin Connect (" : (err > 0 ? "Server problem (" : "No internet on phone (")) + err + ")";
        }
        if (link.awaitsCode()) {
            return "Getting your code";
        }
        if (link.fails >= 3) {
            return "NavBridge not answering";
        }
        return _m.phoneAnswered ? "Waiting for Google Maps" : "Connecting to phone";
    }

    // Neither NavBridge nor the cloud bridge knows this watch yet: what to do on either phone.
    private function drawPairing(dc as Graphics.Dc, code as String) as Void {
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();
        var mid = Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER;
        dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.drawText(HALF, SCREEN * 82 / 390, Graphics.FONT_XTINY, "iPhone: open", mid);
        dc.drawText(HALF, SCREEN * 232 / 390, Graphics.FONT_XTINY, "and enter this code", mid);
        dc.drawText(HALF, SCREEN * 306 / 390, Graphics.FONT_XTINY, "Android: open NavBridge", mid);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(HALF, SCREEN * 116 / 390, Graphics.FONT_XTINY, "navmap.download/iphone", mid);
        dc.drawText(HALF, SCREEN * 176 / 390, Graphics.FONT_NUMBER_MEDIUM, code, mid);
    }

    // Draws the map turned so the way we face is up, with our position at (HALF, MARK_Y). After a zoom change
    // the current image is shown scaled until the sharp one arrives.
    private function drawMap(dc as Graphics.Dc, img as WatchUi.BitmapResource or Graphics.BitmapReference, lat as Double, lon as Double, z as Number) as Void {
        var off = offsetPx(lat, lon, _imgLat, _imgLon, _imgZoom);
        var dz = z - _imgZoom;
        if (dz > 2 || dz < -2) {
            dz = 0;
        }
        var k = dz >= 0 ? (1 << dz).toFloat() : 1.0 / (1 << -dz);
        // Our pixel in the image.
        var ix = (_imgHalfW + off[0]).toFloat();
        var iy = (_imgHalfH + off[1]).toFloat();
        try {
            var full = (dc has :drawBitmap2) ? fullMap(img) : null;
            var bb = (dc has :drawBitmap2) && full == null ? turnBuffer() : null;
            if (full != null) {
                // Screen = (HALF, HALF) + k * R * (map pixel - q), q being the map pixel at the screen's centre.
                var qx = ix + _rs * (MARK_Y - HALF) / k;
                var qy = iy - _rc * (MARK_Y - HALF) / k;
                var m00 = k * _rc;
                var m01 = k * _rs;
                var m10 = -k * _rs;
                var m11 = k * _rc;
                var t = new Graphics.AffineTransform();
                t.setMatrix([m00, m01, HALF - m00 * qx - m01 * qy, m10, m11, HALF - m10 * qx - m11 * qy]);
                dc.drawBitmap2(0, 0, full, {:transform => t});
            } else if (bb != null) {
                // The map point at the screen's centre, which is ahead of us: q = ours + R^-1 (0, HALF - MARK_Y) / k.
                var qx = ix + _rs * (MARK_Y - HALF) / k;
                var qy = iy - _rc * (MARK_Y - HALF) / k;
                var bdc = bb.getDc();
                bdc.setColor(MAP_GROUND, MAP_GROUND);
                bdc.clear();
                bdc.drawBitmap((BUF / 2 - qx).toNumber(), (BUF / 2 - qy).toNumber(), img);
                // Screen = (HALF, HALF) + k * R * (buffer pixel - buffer centre), R turning by -_rot.
                var m00 = k * _rc;
                var m01 = k * _rs;
                var m10 = -k * _rs;
                var m11 = k * _rc;
                var b2 = BUF / 2.0;
                var t = new Graphics.AffineTransform();
                t.setMatrix([m00, m01, HALF - (m00 + m01) * b2, m10, m11, HALF - (m10 + m11) * b2]);
                dc.drawBitmap2(0, 0, bb, {:transform => t});
            } else if (dz == 0 || !(dc has :drawScaledBitmap)) {
                _rot = 0.0;   // can't turn: north up, with route and chevron to match
                _rc = 1.0;
                _rs = 0.0;
                dc.drawBitmap(HALF - ix.toNumber(), MARK_Y - iy.toNumber(), img);
            } else {
                _rot = 0.0;
                _rc = 1.0;
                _rs = 0.0;
                dc.drawScaledBitmap(HALF - (ix * k).toNumber(), MARK_Y - (iy * k).toNumber(),
                    (_imgHalfW * 2 * k).toNumber(), (_imgHalfH * 2 * k).toNumber(), img);
            }
        } catch (e) {
            // The graphics pool dropped the image: fetch a fresh one.
            _img = null;
            _full = null;
        }
    }

    // The map picture in screen colours (see _full), made again if the graphics pool dropped it. Null if
    // there's no room for it; then it isn't tried again for this picture.
    private function fullMap(img as WatchUi.BitmapResource or Graphics.BitmapReference) as Graphics.BufferedBitmap? {
        if (_fullFailed) {
            return null;
        }
        var ref = _full;
        var bb = ref != null ? ref.get() as Graphics.BufferedBitmap? : null;
        if (bb == null) {
            try {
                _buf = null;   // the square isn't needed while this works
                ref = Graphics.createBufferedBitmap({:width => _imgHalfW * 2, :height => _imgHalfH * 2});
                bb = ref.get() as Graphics.BufferedBitmap?;
                if (bb == null) {
                    throw new Lang.Exception();
                }
                var bdc = bb.getDc();
                bdc.setColor(MAP_GROUND, MAP_GROUND);
                bdc.clear();
                bdc.drawBitmap(0, 0, img);
                _full = ref;
            } catch (e) {
                System.println("map copy: no room, turning through the square");
                _full = null;
                _fullFailed = true;
                return null;
            }
        }
        return bb;
    }

    // The buffer for turning the map, made again if the graphics pool dropped it.
    private function turnBuffer() as Graphics.BufferedBitmap? {
        var ref = _buf;
        var bb = ref != null ? ref.get() as Graphics.BufferedBitmap? : null;
        if (bb == null) {
            ref = Graphics.createBufferedBitmap({:width => BUF, :height => BUF});
            _buf = ref;
            bb = ref.get() as Graphics.BufferedBitmap?;
        }
        return bb;
    }

    // Google's logo and data credit are printed along the bottom of each map picture, which falls outside the
    // round screen. In their place goes the text form Google allows where its logo doesn't fit: "Google Maps",
    // unchanged and on one line, 12-16 sp (FONT_XTINY here is Roboto at about 13 sp), in Google's grey on a light
    // pill so it stays readable over dark roads. The data credit, which names other providers in some countries,
    // is shown by drawCredits.
    private function drawAttribution(dc as Graphics.Dc) as Void {
        var text = attributionText();
        var font = Graphics.FONT_XTINY;
        var w = dc.getTextWidthInPixels(text, font) + 20;
        var h = dc.getFontHeight(font);
        var x = HALF - w / 2;
        var y = ATTR_CY - h / 2;
        _attrX = x;
        _attrY = y;
        _attrW = w;
        _attrH = h;
        dc.setColor(MAP_GROUND, Graphics.COLOR_TRANSPARENT);
        dc.fillRoundedRectangle(x, y, w, h, h / 2);
        dc.setColor(0x5e5e5e, Graphics.COLOR_TRANSPARENT);
        dc.drawText(HALF, ATTR_CY, font, text, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // The map picture's own credit strip fallback (if cw/ch not yet measured)
    private function drawCredits(dc as Graphics.Dc, img as WatchUi.BitmapResource or Graphics.BitmapReference) as Void {
        var w = _imgHalfW;                 // each row is half the picture
        var top = 2 * _imgHalfH - STRIP;   // the strip's first row in the picture
        var x = HALF - w / 2;
        var y = HALF - STRIP - 4;
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.fillRoundedRectangle(x - 10, y - 10, w + 20, 2 * STRIP + 28, 14);
        try {
            dc.setClip(x, y, w, STRIP);
            dc.drawBitmap(x, y - top, img);
            dc.setClip(x, y + STRIP + 8, w, STRIP);
            dc.drawBitmap(x - w, y + STRIP + 8 - top, img);
        } catch (e) {
            _img = null;
            _full = null;
        }
        dc.clearClip();
    }

    // Google-style line: a darker blue edge under the blue, smoothed, with round bends. The screen points are
    // worked out once and drawn twice.
    private function drawRoute(dc as Graphics.Dc, lat as Double, lon as Double, z as Number) as Void {
        var r = _m.route;
        if (r == null || r.size() < 4) {
            return;
        }
        // Points are in 1e-5 degrees; scale factors are worked out once so the loop is integer-friendly.
        var kx = (pxPerDeg(z) / 100000.0d).toFloat();
        var ky = (kx / Math.cos(lat * Math.PI / 180.0d)).toFloat();
        var lat5 = Math.round(lat * 100000.0d).toNumber();
        var lon5 = Math.round(lon * 100000.0d).toNumber();
        // Like Google Maps, only the line ahead of us: it starts at the point of it closest to us.
        var at = routeProgress(r, lat5, lon5, kx / ky);
        // Screen points are north-up offsets from us, turned with the map.
        var ex = (r[at + 1] - lon5 + (r[at + 3] - r[at + 1]) * _sT) * kx;
        var ey = -(r[at] - lat5 + (r[at + 2] - r[at]) * _sT) * ky;
        var cx = HALF + (_rc * ex + _rs * ey).toNumber();
        var cy = MARK_Y + (_rc * ey - _rs * ex).toNumber();
        // Segments near the screen (cheap cull), as runs of points: a run ends where the line leaves it.
        var pts = [] as Array<Number>;
        var px = 0;
        var py = 0;
        var prevOn = false;
        for (var i = at; i + 1 < r.size(); i += 2) {
            var x = cx;
            var y = cy;
            if (i > at) {
                ex = (r[i + 1] - lon5) * kx;
                ey = (lat5 - r[i]) * ky;
                x = HALF + (_rc * ex + _rs * ey).toNumber();
                y = MARK_Y + (_rc * ey - _rs * ex).toNumber();
            }
            var on = x > -400 && x < 790 && y > -400 && y < 790;
            if (i > at && (on || prevOn)) {
                // A run starts where the line comes onto the screen, and at its first point.
                if (!prevOn || pts.size() == 0) {
                    pts.add(RUN_START);
                    pts.add(px);
                    pts.add(py);
                }
                pts.add(x);
                pts.add(y);
            }
            px = x;
            py = y;
            prevOn = on;
        }
        if (pts.size() == 0) {
            return;
        }
        if (dc has :setAntiAlias) {
            dc.setAntiAlias(true);
        }
        strokeRoute(dc, pts, ROUTE_EDGE, 12);
        strokeRoute(dc, pts, ROUTE_BLUE, 8);
        dc.setPenWidth(1);
        if (dc has :setAntiAlias) {
            dc.setAntiAlias(false);
        }
    }

    // The segment of the route we're on: the index in r of its first point, with how far along it we are in _sT.
    // It's searched for a few segments on from last time, because a route can pass the same place twice, then
    // over the rest of the line, and over the whole line when the line is new or we're near none of what's
    // ahead (we went back). c is cos(latitude),
    // which makes 1e-5 degrees of longitude the same length as 1e-5 degrees of latitude.
    private function routeProgress(r as Array<Number>, lat5 as Number, lon5 as Number, c as Float) as Number {
        var trip = _m.trip;
        if (trip != null && trip.line == r) {
            _sT = trip.part;   // worked out with this fix already
            return trip.at;
        }
        if (r != _cutRoute) {
            _cutRoute = r;
            _cutAt = -1;
        }
        var found = false;
        if (_cutAt >= 0) {
            nearestSegment(r, _cutAt, _cutAt + 2 * CUT_AHEAD, lat5, lon5, c);
            found = _sD2 <= CUT_FAR * CUT_FAR;
            if (!found) {
                // A GPS jump (a flyover, tall buildings) or a long dimmed spell: look on along the rest of the
                // line before going back to road already driven, which a search of the whole line can pick.
                nearestSegment(r, _cutAt, r.size(), lat5, lon5, c);
                found = _sD2 <= CUT_FAR * CUT_FAR;
            }
        }
        if (!found) {
            nearestSegment(r, 0, r.size(), lat5, lon5, c);
        }
        _cutAt = _sAt;
        return _sAt;
    }

    private function nearestSegment(r as Array<Number>, from as Number, to as Number, lat5 as Number, lon5 as Number, c as Float) as Void {
        _sD2 = -1.0;
        for (var i = from; i + 3 < r.size() && i <= to; i += 2) {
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
            if (_sD2 < 0.0 || d2 < _sD2) {
                _sD2 = d2;
                _sAt = i;
                _sT = t;
            }
        }
    }

    private function strokeRoute(dc as Graphics.Dc, pts as Array<Number>, color as Number, w as Number) as Void {
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(w);
        var rad = w / 2;
        var px = 0;
        var py = 0;
        var i = 0;
        while (i + 1 < pts.size()) {
            var start = pts[i] == RUN_START;
            if (start) {
                i++;
            }
            var x = pts[i];
            var y = pts[i + 1];
            if (!start) {
                dc.drawLine(px, py, x, y);
            }
            // Fills the notch a wide line leaves at each bend.
            if (x > -rad && x < SCREEN + rad && y > -rad && y < SCREEN + rad) {
                dc.fillCircle(x, y, rad);
            }
            px = x;
            py = y;
            i += 2;
        }
    }

    // Our chevron: straight up when the map turns with us, otherwise the way we face on a north-up map.
    private function drawMarker(dc as Graphics.Dc, onMap as Boolean) as Void {
        // Straight up when the map turns with us.
        var h = _m.mapHeading - _rot;
        var cy = onMap ? MARK_Y : HALF;
        var s = Math.sin(h);
        var c = Math.cos(h);
        var pts = [[0.0, -20.0], [13.0, 14.0], [0.0, 6.0], [-13.0, 14.0]];
        var poly = [] as Array<[Numeric, Numeric]>;
        for (var i = 0; i < pts.size(); i++) {
            var x = pts[i][0];
            var y = pts[i][1];
            poly.add([(HALF + x * c - y * s).toNumber(), (cy + x * s + y * c).toNumber()]);
        }
        dc.setColor(0x1f2933, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(HALF, cy, 26);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(HALF, cy, 23);
        dc.setColor(_m.hasFix ? 0x1a73e8 : Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon(poly);
    }

    private function drawBanner(dc as Graphics.Dc) as Void {
        // Dark green, and route blue from "turn now" on, so a glance says this is the turn. Grey once it is old.
        var bg = _m.stale(System.getTimer()) ? 0x555555 : (_m.turnNow ? ROUTE_BLUE : 0x0b3d2e);
        dc.setColor(bg, bg);
        var bh = SCREEN * 128 / 390;
        dc.fillRectangle(0, 0, SCREEN, bh);
        // A quiet reminder that this is a trial; the phone card carries the price and the unlock link.
        var trial = getApp().trialLabel();
        if (trial.length() > 0) {
            dc.setColor(0x9fe0b0, Graphics.COLOR_TRANSPARENT);
            dc.drawText(SCREEN * 14 / 390, SCREEN * 14 / 390, Graphics.FONT_XTINY, trial,
                Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
        }
        // Google's own maneuver arrow (48x48 bitmap) drawn at 1.5x.
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        drawArrow(dc, SCREEN * 84 / 390, SCREEN * 26 / 390);
        drawDistance(dc, SCREEN * 166 / 390, SCREEN * 58 / 390, Graphics.TEXT_JUSTIFY_LEFT);
        var instr = _m.instr;
        if (instr.length() > 0) {
            if (!instr.equals(_instrFor)) {
                _instrFor = instr;
                var fit = Graphics.fitTextToArea(instr, Graphics.FONT_XTINY, SCREEN * 300 / 390, 30, true);
                _instrFit = fit != null ? fit : instr;
            }
            dc.drawText(HALF, SCREEN * 110 / 390, Graphics.FONT_XTINY, _instrFit, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
    }

    // "350 m": the number in the big digits font (which has no letters), the unit after it in a text font.
    private function drawDistance(dc as Graphics.Dc, x as Number, y as Number, justify as Number) as Void {
        var text = _m.liveText;
        if (text.length() == 0) {
            return;
        }
        var cut = text.find(" ");
        var num = cut != null ? text.substring(0, cut) : text;
        var unit = cut != null ? text.substring(cut + 1, text.length()) : "";
        var numFont = Graphics.FONT_NUMBER_MILD;
        // Anything that isn't digits (e.g. "Now") goes in a normal font.
        var chars = num != null ? num.toCharArray() : [] as Array<Char>;
        for (var i = 0; i < chars.size(); i++) {
            var ch = chars[i].toNumber();
            if (!((ch >= 48 && ch <= 57) || ch == 46 || ch == 44)) {   // 0-9 . ,
                numFont = Graphics.FONT_MEDIUM;
                unit = "";
                num = text;
                break;
            }
        }
        if (num == null) {
            return;
        }
        var nw = dc.getTextWidthInPixels(num, numFont);
        var uw = unit != null && unit.length() > 0 ? dc.getTextWidthInPixels(" " + unit, Graphics.FONT_TINY) : 0;
        var left = justify == Graphics.TEXT_JUSTIFY_CENTER ? x - (nw + uw) / 2 : x;
        var vc = Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER;
        dc.drawText(left, y, numFont, num, vc);
        if (uw > 0) {
            dc.drawText(left + nw, y + 6, Graphics.FONT_TINY, " " + unit, vc);
        }
    }

    private function drawArrow(dc as Graphics.Dc, ox as Number, oy as Number) as Void {
        var r = _m.arrowRects;
        if (r == null) {
            return;
        }
        for (var i = 0; i + 3 < r.size(); i += 4) {
            dc.fillRectangle(ox + r[i], oy + r[i + 1], r[i + 2], r[i + 3]);
        }
    }

    // Dimmed screen: black, with only the next turn (or the time) in grey. Burn-in rules: at most 10% of
    // the pixels lit, and no pixel lit for more than three minutes in a row, so it swaps between an upper
    // and a lower spot every minute.
    private function drawLowPower(dc as Graphics.Dc) as Void {
        var t = System.getClockTime();
        var y = t.min % 2 == 0 ? (SCREEN * 62 / 390) : (SCREEN * 206 / 390);
        dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
        if (_m.navActive) {
            drawArrow(dc, HALF - (SCREEN * 36 / 390), y);
            drawDistance(dc, HALF, y + (SCREEN * 96 / 390), Graphics.TEXT_JUSTIFY_CENTER);
            if (_m.stale(System.getTimer())) {
                dc.drawText(HALF, y + (SCREEN * 134 / 390), Graphics.FONT_XTINY, staleText(),
                    Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            }
        } else {
            dc.drawText(HALF, y + (SCREEN * 50 / 390), Graphics.FONT_NUMBER_MILD, t.hour.format("%02d") + ":" + t.min.format("%02d"),
                Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
            dc.drawText(HALF, y + (SCREEN * 96 / 390), Graphics.FONT_XTINY, _m.endAt != null ? _m.endText : "NavMap",
                Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
    }

    private function drawPill(dc as Graphics.Dc, y as Number, text as String, font as Graphics.FontDefinition) as Void {
        var w = dc.getTextWidthInPixels(text, font) + 24;
        var ph = SCREEN * 34 / 390;
        var pr = ph / 2;
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_TRANSPARENT);
        dc.fillRoundedRectangle(HALF - w / 2, y - pr, w, ph, pr);
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(HALF, y, font, text, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }
}

// START shows the map's credits, and Back asks before leaving. Every other button, tap and swipe is
// swallowed, so nothing else pops up over the map.
class MapDelegate extends WatchUi.BehaviorDelegate {
    private var _view as MapView;

    function initialize(view as MapView) {
        BehaviorDelegate.initialize();
        _view = view;
    }

    function onPreviousPage() as Boolean {
        return true;
    }

    function onNextPage() as Boolean {
        return true;
    }

    // For another iPhone: shows a pairing code again (NavLink.toggleCode).
    function onMenu() as Boolean {
        getApp().link.toggleCode();
        return true;
    }

    function onSelect() as Boolean {
        _view.showCredits();
        return true;
    }

    // Tap on the Google label shows credits. Taps anywhere else do nothing to avoid accidental touches.
    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        var c = evt.getCoordinates();
        if (_view.isAttributionTap(c[0], c[1])) {
            _view.showCredits();
        }
        return true;
    }

    // Back asks before leaving, so a stray press while riding doesn't close the map.
    function onBack() as Boolean {
        getApp().askedAt = System.getTimer();
        WatchUi.pushView(new WatchUi.Confirmation("Exit NavMap?"), new ExitDelegate(), WatchUi.SLIDE_IMMEDIATE);
        return true;
    }
}

class ExitDelegate extends WatchUi.ConfirmationDelegate {
    function initialize() {
        ConfirmationDelegate.initialize();
    }

    function onResponse(response as WatchUi.Confirm) as Boolean {
        if (response == WatchUi.CONFIRM_YES) {
            getApp().exitRequested = true;
        }
        return true;
    }
}
