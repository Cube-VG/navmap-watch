# Cloud bridge: NavMap for iPhone

Does for an iPhone what NavBridge does on Android. A Cloudflare Worker with one Durable Object per watch. It gives the
watch a whole trip at once, and the watch guides itself (`watch/source/Trip.mc`).

| Address | Who | What |
|---|---|---|
| `GET /iphone/nav` | watch | `pair` (a code to show), `idle`, `fix` (needs a position), `trip`, `same`, `err` |
| `POST /iphone/go` | Shortcut or page | `p` phone code, `u` what Google Maps shared, `m` car, motorbike, cycle or walk |
| `GET /iphone` | user | setup page; its buttons post to `/iphone/pair`, `mode`, `stop` and `forget` |

Each question wakes the iPhone's mobile radio, so the watch asks when there may be news: when someone looks at it, along
with a map picture (on a trip), and otherwise every 20 s while waiting for a place and every 5 minutes on a trip (`watch/source/NavLink.mc`).

A watch that sends `aw=1` has the arrow shapes built in and gets trips without them. Older ones (2.5) still get them.

The trip's format is described at `stretch()` in `src/trip.js`; lines and arrows are as in `tools/navcodec.py`.

    node --test                 # tests
    node tools/bench.mjs        # time of the server's own work
    node tools/dev.mjs --fake   # a stand-in for the watch simulator (tools/build-watch.sh fr165 --sim)
    node tools/make-arrows.mjs  # after changing an arrow

Publish: `tools/publish.sh`, which tests, deploys and checks the live site.
