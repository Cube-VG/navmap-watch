// One Durable Object per watch: its pairing, its Google key, where it is going, and the trip. One copy, always up to
// date, so a place shared on the phone is there for the watch's very next question (KV could take a minute).

import { Trouble, computeRoute, resolveLink } from "./google.js";
import { decode, encode, lengths } from "./polyline.js";
import { destination, isGoogleLink, readShare } from "./share.js";
import { buildTrip, locate, stretch } from "./trip.js";
import { hex, open, randomHex, same, seal, sha256 } from "./secrets.js";

const TRIP_MS = 12 * 3600_000; // a destination older than this is forgotten
const CODE_MS = 10 * 60_000;
const ON_TRIP_M = 100; // NavMap opened again this close to the trip: carry on with it
const REROUTE_MS = 4_000; // never more often, whatever the watch asks
const RETRY_MS = 15_000; // after Google said no, the watch (which asks every 2 s) hears the same answer this long
const POSITION_MS = 120_000;

export class Watch {
  constructor(state, env) {
    this.state = state;
    this.store = state.storage;
    this.env = env;
    this.at = null; // the last position, in memory only
    this.trip = undefined; // not read yet
    this.routing = null;
    this.routedAt = 0;
  }

  async fetch(request) {
    const { op, ...args } = await request.json();
    try {
      return Response.json(await this[`on_${op}`](args));
    } catch (e) {
      if (e instanceof Trouble) return Response.json({ trouble: e.message });
      throw e;
    }
  }

  // ---- the watch asks -------------------------------------------------------------------------

  async on_nav({ name, q }) {
    const user = await this.store.get("user");
    // A watch that is paired shows a new code when its owner asks for one (another iPhone, or a lost pairing). The old
    // pairing stays until the code is used.
    if (user && q.newCode === false) await this.store.delete("code");
    if (!user || q.newCode || (await this.store.get("code"))?.until > Date.now()) return { t: "pair", c: await this.code(name) };
    const key = await this.key(user);
    const reply = q.kf === key.slice(-6) ? {} : { mk: key };
    if (q.at) this.at = { ...q.at, seen: Date.now() };

    const goal = await this.goal();
    let trip = goal && (await this.current());
    if (trip && q.done === trip.version) {
      await this.clear();
      return { ...reply, t: "idle" };
    }
    if (!goal) return { ...reply, t: "idle" };

    const known = trip && q.rv === trip.version;
    const justRouted = Date.now() - this.routedAt < REROUTE_MS;
    let from = known ? q.mt : null;
    try {
      if (trip && known && q.off && !justRouted) {
        trip = await this.route(user, goal);
        from = 0;
      } else if (!trip || (!known && q.at)) {
        const on = trip ? locate(trip, q.at.lat * 1e5, q.at.lng * 1e5, ON_TRIP_M) : null;
        if (on == null && !(trip && justRouted)) {
          if (!this.here()) return { ...reply, t: "fix", i: "Place received" };
          trip = await this.route(user, goal);
          from = 0;
        } else {
          from = on ?? 0;
        }
      }
    } catch (e) {
      if (!(e instanceof Trouble)) throw e;
      return { ...reply, t: "err", i: e.message };
    }
    if (from == null && known) return { ...reply, t: "same" };
    return { ...reply, t: "trip", rv: trip.version, ...stretch(trip, from ?? 0, q.arrows) };
  }

  here() {
    return this.at && Date.now() - this.at.seen < POSITION_MS ? this.at : null;
  }

  // Asked twice at once (the watch gave up waiting and asks again), Google is still asked once.
  route(user, goal) {
    const failed = this.failed;
    if (failed?.since === goal.since && Date.now() - failed.at < RETRY_MS) throw failed.error;
    if (this.routing?.since !== goal.since) {
      const routing = { since: goal.since };
      routing.trip = this.newRoute(user, goal)
        .catch((error) => {
          this.failed = { since: goal.since, at: Date.now(), error };
          throw error;
        })
        .finally(() => {
          if (this.routing === routing) this.routing = null;
        });
      this.routing = routing;
    }
    return this.routing.trip;
  }

  async newRoute(user, goal) {
    const route = await computeRoute(await this.key(user), this.here(), goal.to, goal.mode, user.language);
    const trip = buildTrip(route, goal.to.name, user.language);
    if (!trip) throw new Trouble("Google found no route");
    trip.version = ((await this.store.get("version")) ?? 0) + 1;
    // Another place was shared meanwhile: this route is no longer wanted.
    if ((await this.store.get("goal"))?.since !== goal.since) throw new Trouble("Changing destination");
    const { along, line, ...rest } = trip;
    await this.store.put({ version: trip.version, trip: { ...rest, line: encode(line) } });
    this.trip = trip;
    this.routedAt = Date.now();
    return trip;
  }

  async current() {
    if (this.trip === undefined) {
      const kept = await this.store.get("trip");
      this.trip = null;
      if (kept) {
        const line = decode(kept.line);
        this.trip = { ...kept, line, along: lengths(line) };
      }
    }
    return this.trip;
  }

  async goal() {
    const goal = await this.store.get("goal");
    if (goal && Date.now() - goal.since > TRIP_MS) {
      await this.clear();
      return null;
    }
    return goal ?? null;
  }

  async clear() {
    this.trip = null;
    this.at = null;
    await this.store.delete(["goal", "trip"]);
  }

  // Set when a place is shared: a trip nobody finished is deleted then, not only the next time the watch asks.
  async alarm() {
    await this.goal();
  }

  // ---- the phone sends ------------------------------------------------------------------------

  async on_go({ secret, text, mode }) {
    const user = await this.user(secret);
    const share = readShare(text);
    let to = null;
    if (share.url) {
      if (!isGoogleLink(share.url)) throw new Trouble("That isn't a Google Maps link");
      to = destination(await resolveLink(share.url), share.name);
    } else if (share.words.length) {
      to = { address: share.words.join(", "), name: share.words[0] };
    }
    if (!to) throw new Trouble("That link doesn't name a place. Open the place in Google Maps, then share it.");
    const goal = { to, mode: mode ?? user.mode, since: Date.now() };
    this.trip = null;
    await this.store.delete(["trip", "code"]);
    await this.store.put({ goal, user: { ...user, mode: goal.mode } });
    await this.store.setAlarm?.(goal.since + TRIP_MS + 1000);
    const label = to.name ?? "your place";
    // The watch is open and has said where it is: have the route ready before it asks.
    // On a trip it hasn't: it asks seldom, but at once when someone looks at it (NavLink.looked).
    if (!this.here()) return { message: `${label}: open NavMap on your watch, or look at it if it is open` };
    const trip = await this.route(user, goal);
    const min = Math.max(1, Math.round(trip.seconds / 60));
    const time = min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
    return { message: `${label}: ${(trip.meters / 1000).toFixed(1)} km, ${time}. On your watch now.` };
  }

  async on_stop({ secret }) {
    await this.user(secret);
    await this.clear();
    return { message: "Navigation stopped" };
  }

  // The page opens: is this phone still the watch's, and how does it travel?
  async on_hello({ secret }) {
    return { mode: (await this.user(secret)).mode };
  }

  async on_mode({ secret, mode }) {
    const user = await this.user(secret);
    if (mode) await this.store.put("user", { ...user, mode });
    return { message: "Saved" };
  }

  async on_pair({ name, key, language }) {
    const secret = randomHex(16);
    await this.clear();
    await this.store.delete("code");
    await this.store.put("user", { key: await seal(this.env.KEY_SECRET, key), secret: await sha256(secret), mode: "car", language, agreed: Date.now() });
    return { phone: `${name}.${secret}` };
  }

  async on_forget({ secret }) {
    await this.user(secret);
    this.trip = null;
    this.at = null;
    this.plainKey = null;
    await this.store.deleteAll();
    return { message: "Forgotten. Your key and pairing are deleted." };
  }

  async user(secret) {
    const user = await this.store.get("user");
    if (!user || !same(await sha256(String(secret ?? "")), user.secret)) throw new Trouble("This phone isn't paired with a watch. Open navmap.download/iphone");
    return user;
  }

  async key(user) {
    if (this.plainKey?.sealed !== user.key) this.plainKey = { sealed: user.key, key: await open(this.env.KEY_SECRET, user.key) };
    return this.plainKey.key;
  }

  // The six digits the watch shows until someone types them in.
  async code(name) {
    const kept = await this.store.get("code");
    if (kept && kept.until > Date.now() + 60_000) return kept.code;
    for (;;) {
      const code = String(100000 + (Number.parseInt(hex(crypto.getRandomValues(new Uint8Array(4))), 16) % 900000));
      if (await codeStub(this.env, code).fetch("https://code/", { method: "POST", body: JSON.stringify({ put: name, ms: CODE_MS }) }).then((r) => r.json())) {
        await this.store.put("code", { code, until: Date.now() + CODE_MS });
        return code;
      }
    }
  }
}

export const codeStub = (env, name) => env.CODES.get(env.CODES.idFromName(name));

/** A pairing code (which watch shows it), or a count of one address's wrong codes. */
export class Code {
  constructor(state) {
    this.store = state.storage;
  }

  async fetch(request) {
    const { put, take, look, miss, ms } = await request.json();
    const now = Date.now();
    let kept = await this.store.get("kept");
    if (kept && kept.until < now) kept = null;
    if (put) {
      if (kept && kept.value !== put) return Response.json(false);
      await this.keep({ value: put, until: now + ms });
      return Response.json(true);
    }
    if (look) return Response.json(kept?.value ?? null);
    if (take) {
      await this.store.deleteAll();
      return Response.json(kept?.value ?? null);
    }
    const count = (kept?.value ?? 0) + (miss ? 1 : 0);
    if (miss) await this.keep({ value: count, until: kept?.until ?? now + ms });
    return Response.json(count);
  }

  async keep(kept) {
    await this.store.put("kept", kept);
    await this.store.setAlarm?.(kept.until + 1000);
  }

  async alarm() {
    await this.store.deleteAll();
  }
}
