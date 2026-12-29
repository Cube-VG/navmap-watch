// The cloud bridge: what NavBridge does on an Android phone, for a watch whose phone is an iPhone.
//   GET  /iphone/nav     the watch asks (watch/source/NavLink.mc)
//   POST /iphone/go      the iPhone's Shortcut, or the page, sends a place
//   GET  /iphone         the setup page; POST /iphone/pair, mode, stop and forget are its other buttons

import { ARROW_SET } from "./arrows.js";
import { MODES, Trouble, checkKey } from "./google.js";
import { setupPage } from "./page.js";
import { plainLanguage } from "./language.js";
import { sha256 } from "./secrets.js";
import { Code, Watch, codeStub } from "./watch.js";

export { Code, Watch };

const WRONG_CODES = 5;
const LOCK_MS = 10 * 60_000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname.replace(/(.)\/$/, "$1")}`;
    try {
      if (route === "GET /iphone/nav") return await nav(url.searchParams, env);
      if (route === "GET /iphone") return await home(request, env);
      if (route === "POST /iphone/go") return await fromPhone(request, env, "go");
      if (route === "POST /iphone/mode") return await fromPhone(request, env, "mode");
      if (route === "POST /iphone/stop") return await fromPhone(request, env, "stop");
      if (route === "POST /iphone/forget") return await fromPhone(request, env, "forget");
      if (route === "POST /iphone/pair") return await pair(request, env);
      return say("Not found", 404);
    } catch (e) {
      if (e instanceof Trouble) return say(e.message, 400);
      console.error(JSON.stringify({ event: "error", route, error: String(e?.stack ?? e) }));
      return say("Something went wrong. Try again.", 500);
    }
  },
};

const watchStub = (env, name) => env.WATCHES.get(env.WATCHES.idFromName(name));

async function ask(env, name, message) {
  const res = await watchStub(env, name).fetch("https://watch/", { method: "POST", body: JSON.stringify(message) });
  return res.json();
}

async function nav(q, env) {
  const token = q.get("k") ?? "";
  if (!/^[0-9a-f]{32}$/.test(token)) return say("No watch token", 400);
  const number = (name) => (/^-?\d{1,10}$/.test(q.get(name) ?? "") ? Number(q.get(name)) : null);
  const la = number("la");
  const lo = number("lo");
  const hd = number("hd");
  const placed = la != null && lo != null && Math.abs(la) <= 9e6 && Math.abs(lo) <= 18e6 && (la !== 0 || lo !== 0);
  const name = (await sha256(token)).slice(0, 32);
  const reply = await ask(env, name, {
    op: "nav",
    name,
    q: {
      rv: number("rv") ?? 0,
      kf: q.get("kf"),
      mt: number("mt"),
      done: number("dn"),
      off: q.get("off") === "1",
      arrows: number("aw") !== ARROW_SET,
      newCode: q.has("np") ? q.get("np") === "1" : null,
      at: placed ? { lat: la / 1e5, lng: lo / 1e5, heading: hd != null && hd >= 0 && hd < 360 ? hd : null } : null,
    },
  });
  return Response.json(reply, { headers: { "Cache-Control": "no-store" } });
}

async function fromPhone(request, env, op) {
  const body = await read(request);
  const [name, secret] = String(body.p ?? "").trim().split(".");
  if (!/^[0-9a-f]{32}$/.test(name) || !secret) throw new Trouble("This phone isn't paired with a watch. Open navmap.download/iphone");
  const mode = String(body.m ?? "").toLowerCase();
  const reply = await ask(env, name, { op, secret, text: body.u, mode: mode in MODES ? mode : undefined });
  if (reply.trouble) return say(reply.trouble, 400);
  const res = say(reply.message);
  if (op === "forget") res.headers.set("Set-Cookie", cookie(""));
  return res;
}

async function pair(request, env) {
  const body = await read(request);
  const code = String(body.code ?? "").replace(/\D/g, "");
  const key = String(body.key ?? "").trim();
  if (body.agree !== true) throw new Trouble("Tick the box to agree first.");
  if (!/^AIza[0-9A-Za-z_-]{35}$/.test(key)) throw new Trouble("That isn't a Google Maps key: it starts with AIza and has 39 characters.");
  const misses = codeStub(env, `ip:${request.headers.get("CF-Connecting-IP") ?? "local"}`);
  const ask1 = (stub, message) => stub.fetch("https://code/", { method: "POST", body: JSON.stringify(message) }).then((r) => r.json());
  if ((await ask1(misses, {})) >= WRONG_CODES) return say("Too many wrong codes. Wait 10 minutes.", 429);
  // Looked at first and used up last: a mistyped key doesn't cost the code, and without a right code Google isn't asked.
  const found = (how) => (code.length === 6 ? ask1(codeStub(env, code), how) : null);
  if (!(await found({ look: true }))) {
    await ask1(misses, { miss: true, ms: LOCK_MS });
    throw new Trouble("That code isn't right. Check the watch: it changes every 10 minutes.");
  }
  await checkKey(key);
  const name = await found({ take: true });
  if (!name) throw new Trouble("That code was just used. Check the watch for a new one.");
  const { phone } = await ask(env, name, { op: "pair", name, key, language: plainLanguage(request.headers.get("Accept-Language")) });
  return new Response("Connected", { headers: { "Set-Cookie": cookie(phone), "Cache-Control": "no-store" } });
}

// The phone's code is kept in a cookie the server sets. Safari deletes what a page itself stores after 7 days.
const cookie = (phone) => `navmap=${phone}; Path=/iphone; Max-Age=${phone ? 400 * 86400 : 0}; Secure; HttpOnly; SameSite=Lax`;

async function home(request, env) {
  const phone = (request.headers.get("Cookie") ?? "").match(/(?:^|; )navmap=([0-9a-f]{32}\.[0-9a-f]{32})(?:;|$)/)?.[1];
  if (!phone) return page(setupPage(null));
  const [name, secret] = phone.split(".");
  const known = await ask(env, name, { op: "hello", secret });
  return known.trouble ? page(setupPage(null), cookie("")) : page(setupPage({ phone, mode: known.mode }), cookie(phone));
}

async function read(request) {
  const text = await request.text();
  if (text.length > 10_000) throw new Trouble("Too long");
  try {
    return JSON.parse(text) ?? {};
  } catch {
    return Object.fromEntries(new URLSearchParams(text));
  }
}

const say = (text, status = 200) => new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
const page = (html, setCookie) =>
  new Response(html, {
    headers: {
      ...(setCookie && { "Set-Cookie": setCookie }),
      "Cache-Control": "no-store",
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
    },
  });
