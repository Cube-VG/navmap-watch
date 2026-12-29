# Performance: what we measure, and what we deliberately don't do

NavMap is a static site on a CDN, an Android app that talks to Google's APIs and a local socket, and a watch app.
That shape decides which performance advice applies. This file records the decisions so they don't get re-litigated
every time someone shares a generic "web performance checklist".

## What we changed

### 1. The redraw loop stops shouting once a second

`MainActivity` ran `render()` every second forever, and `render()` wrote three Crashlytics custom keys each time. On a
two-hour ride with the app open that is 7,200 full redraws and ~21,600 custom-key writes to display values that change
once a session.

Now the interval adapts: **1 s while a ride, a simulator run or a Garmin Connect handshake is live, 5 s when idle**, and
the Crashlytics keys are gone altogether: crash reports now carry no custom keys (see [PRIVACY.md](PRIVACY.md)).

### 2. Screenshots are WebP

| | Before | After |
|---|---|---|
| watch-map | 52.6 KB PNG | 17.6 KB |
| watch-turn | 50.9 KB PNG | 18.7 KB |
| watch-dimmed | 33.9 KB PNG | 2.9 KB |
| **total** | **137.4 KB** | **39.1 KB (−72%)** |

`og:image` stays a JPEG: social crawlers do not reliably accept WebP.

### 3. On an iPhone the watch asks only when there may be news

There is no NavMap app on an iPhone, so nothing of ours runs or keeps memory there. What NavMap costs its battery is
the watch's questions to `navmap.download`: each one wakes the mobile radio, which then stays on for about 10 s more.
Now the watch asks when someone looks at it, along with a map picture, and otherwise seldom (`NavLink.mc`).

The same 10.6 km ride in the simulator, version 2.5 and this one side by side (2026-12-29). The screen stayed on, and
the simulator loads no map pictures, so looks and pictures come on top:

| | Before | After |
|---|---|---|
| Questions on the ride (19 min) | 74 | 4 |
| Radio on because of them, at 10 s each | 63 % | 3 % |
| Questions while waiting for a place (200 s) | 98 | 27 |

- No signal: it tries again after 5, 10, 20, then 40 s, not every 5 s. On a trip it stops after 3 tries, until the next
  look at the watch, unless it needs a new route.
- Screen off (not only dimmed): no map pictures are fetched.
- The price: a place shared during a ride is there when you look at the watch, or within 5 minutes, not 15 s.

Over Bluetooth, half of every trip was drawings of arrows, the same ones each time. They are in the watch app now
(`watch/resources/arrows`), so a new route is on the watch sooner, which counts most after a wrong turn:

| Trip | Before | After |
|---|---|---|
| Walk, 9 turns | 1,243 bytes | 648 |
| City, 10.6 km, 16 turns | 2,616 bytes | 1,333 |
| First 25 km of 350 km, 15 turns | 2,345 bytes | 1,510 |

Worked out with Garmin Connect's own format for sending data to a watch (`tools/sim-phone.py`), not timed on a phone.

Not measured: a real iPhone's battery. Rust would change nothing: the watch runs only Monkey C, and the server needs
0.06 to 0.42 ms for a trip (`bridge/tools/bench.mjs`).

### 4. Real-user timing

- **Android:** none. Firebase Performance Monitoring was tried and then removed, so that the phone app sends nothing
  but crash reports (see [PRIVACY.md](PRIVACY.md)).
- **Website:** enable **Cloudflare Web Analytics** in the dashboard. It is free, cookieless, and for a proxied domain it
  needs **no code at all**.

## What we already do, so nobody "adds" it again

| Practice | Status |
|---|---|
| Brotli/gzip | Cloudflare sends `content-encoding: br` |
| CDN for static files | Cloudflare, `cf-cache-status: HIT` |
| Build-time rendering | The site is static HTML, built by hand and pushed |
| HTTP timeouts | `CreditProbe` 5s/5s; `RoutesClient` 10s/15s and 5s/8s |
| Self-hosted, limited fonts | DM Sans **variable** woff2, one file covering weights 400–800 |
| Lazy-loading images | Every below-the-fold image on the home page |
| Avoiding duplicate map requests | `MapView.mc` refetches only when the current picture stops covering the rider, with a 25 s floor, holds off near turns, and fetches nothing while the screen is dimmed or off |
| Background threads on Android | `CreditProbe` and `RoutesClient` do their own thread work |

## What we deliberately skip

These are sound practices for a server with a database. NavMap has neither.

| Practice | Why not |
|---|---|
| Redis cache, connection pooling, N+1 fixes, indexes, `SELECT` only needed columns | No database |
| Background job queue | No long server work; Android already threads its I/O |
| OpenTelemetry tracing, servers near a database, load balancing | No servers |
| Paginating API results, virtualizing long lists | One JSON object per poll; the longest list is a 10-row checklist |
| Debouncing search/autocomplete | There is no search box on any surface |
| Splitting JS by page | One 6.7 KB deferred file |
| Streaming AI tokens | No AI in the product |
| Skeleton loading screens | The page paints from cache; a skeleton would flash. The watch's own "no map yet" state is the equivalent |

If any of these ever becomes true — a backend for licence checks, say — the entry moves out of this table.

## How to look at the numbers once they exist

- **Cloudflare → Web Analytics:** page views, LCP, INP and CLS from real browsers, no cookie banner needed.
