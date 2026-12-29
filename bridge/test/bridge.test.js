import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import worker, { Code, Watch } from "../src/index.js";
import { plainLanguage } from "../src/language.js";
import { decode } from "../src/polyline.js";
import { destination, readShare } from "../src/share.js";
import { shortcut } from "../tools/make-shortcut.mjs";
import { fakeEnv, fakeGoogle } from "./fake.js";

const city = readFileSync(new URL("./fixtures/city.json", import.meta.url), "utf8");
const KEY = `AIza${"x".repeat(35)}`;
const START = { la: 1297670, lo: 7757130 };
const PIN = "https://www.google.com/maps/place/Forum/@12.93,77.61,17z/data=!3m1!4b1!4m6!3m5!1s0x3bae!8m2!3d12.9352!4d77.6245";

function setUp(answers = {}) {
  const env = fakeEnv({ Watch, Code });
  const asked = fakeGoogle({ route: () => new Response(city), links: { "https://maps.app.goo.gl/abc": PIN }, ...answers });
  const call = (path, init) => worker.fetch(new Request(`https://navmap.download${path}`, init), env);
  const post = async (path, body, headers = {}) => {
    const res = await call(path, { method: "POST", body: JSON.stringify(body), headers });
    return { status: res.status, text: await res.text(), cookie: res.headers.get("Set-Cookie") };
  };
  const token = "0123456789abcdef".repeat(2);
  const nav = async (q = {}, k = token) => (await call(`/iphone/nav?${new URLSearchParams({ k, rv: 0, kf: KEY.slice(-6), ...q })}`)).json();
  const pair = async (k = token) => {
    const { c } = await nav({}, k);
    const { status, text, cookie } = await post("/iphone/pair", { code: c, key: KEY, agree: true });
    assert.equal(status, 200, text);
    return cookie.match(/^navmap=([^;]+); Path=\/iphone; Max-Age=34560000; Secure; HttpOnly; SameSite=Lax$/)[1];
  };
  const routes = () => asked.filter((a) => a.body?.destination && a.body.travelMode !== "WALK").length;
  return { env, asked, call, post, nav, pair, routes, token };
}

test("from an unknown watch to its first turn", async () => {
  const t = setUp();
  const { c } = await t.nav();
  assert.match(c, /^\d{6}$/);
  assert.equal((await t.nav()).c, c, "the code stays while it's valid");
  const phone = await t.pair();
  assert.deepEqual(await t.nav({ kf: "none" }), { mk: KEY, t: "idle" });
  assert.deepEqual(await t.nav(START), { t: "idle" });

  const sent = await t.post("/iphone/go", { p: phone, u: "Forum\nhttps://maps.app.goo.gl/abc", m: "Car" });
  assert.match(sent.text, /^Forum: 10\.6 km, 20 min/);
  assert.equal(t.routes(), 1, "the route is ready before the watch asks");
  const trip = await t.nav(START);
  assert.equal(t.routes(), 1);
  assert.equal(trip.t, "trip");
  assert.equal(trip.S[0].split("|")[1], "UTURN_RIGHT");
  assert.ok(decode(trip.P).length > 20);

  assert.deepEqual(await t.nav({ rv: trip.rv }), { t: "same" });
  const later = await t.nav({ rv: trip.rv, mt: 5000 });
  assert.ok(later.m0 > 4000 && later.m0 <= 5000);
  assert.deepEqual(await t.nav({ rv: 0, dn: trip.rv }), { t: "idle" });
  assert.deepEqual(await t.nav(START), { t: "idle" }, "an ended trip doesn't come back");
});

test("a watch with the arrows built in gets half the bytes; an older one, or one with other arrows, gets them all", async () => {
  const t = setUp();
  const phone = await t.pair();
  await t.nav(START);
  await t.post("/iphone/go", { p: phone, u: PIN });
  const old = await t.nav(START);
  const { A, ...rest } = old;
  assert.equal(A.UTURN_RIGHT.length > 50, true);
  assert.deepEqual(await t.nav({ ...START, aw: 1 }), rest);
  assert.ok(JSON.stringify(rest).length < 0.55 * JSON.stringify(old).length);
  assert.deepEqual(await t.nav({ ...START, aw: 99 }), old);
});

test("shared before NavMap is open: the watch's first question brings the trip", async () => {
  const t = setUp();
  const phone = await t.pair();
  assert.match((await t.post("/iphone/go", { p: phone, u: PIN })).text, /open NavMap/);
  assert.deepEqual(await t.nav(), { t: "fix", i: "Place received" });
  assert.equal((await t.nav(START)).t, "trip");
});

test("off the route: a new one, once, going the way the rider goes", async () => {
  const t = setUp();
  const phone = await t.pair();
  await t.nav(START);
  await t.post("/iphone/go", { p: phone, u: PIN });
  const { rv } = await t.nav(START);
  const object = [...t.env.WATCHES.all.values()][0];
  object.routedAt -= 60_000;
  const off = { rv, off: 1, la: 1296000, lo: 7758000, hd: 270 };
  const [a, b] = await Promise.all([t.nav(off), t.nav(off)]);
  assert.equal(a.rv, rv + 1);
  assert.equal(t.routes(), 2);
  assert.equal(t.asked.at(-1).body.origin.location.heading, 270);
  assert.ok(b.rv === rv + 1 || b.t === "same");
  assert.equal((await t.nav({ ...off, rv: a.rv })).t, "same", "not again within seconds");
  assert.equal(t.routes(), 2);
});

test("NavMap opened again carries on with the trip, wherever the rider is on it", async () => {
  const t = setUp();
  const phone = await t.pair();
  await t.nav(START);
  await t.post("/iphone/go", { p: phone, u: PIN });
  const trip = await t.nav(START);
  const line = decode(trip.P);
  const k = 2 * Math.floor(line.length / 4);
  const object = [...t.env.WATCHES.all.values()][0];
  object.trip = undefined; // the server forgot what it had in memory
  const again = await t.nav({ la: line[k], lo: line[k + 1] });
  assert.equal(again.rv, trip.rv);
  assert.ok(again.m0 > 0);
  assert.equal(t.routes(), 1);
});

test("a new place replaces the one a route is still being fetched for", async () => {
  let release;
  const slow = new Promise((r) => (release = r));
  let n = 0;
  const t = setUp({ route: async (b) => (b.travelMode !== "WALK" && ++n === 1 && (await slow), new Response(city)) });
  const phone = await t.pair();
  await t.nav(START);
  const first = t.post("/iphone/go", { p: phone, u: "https://maps.google.com/?q=12.9,77.6" });
  await new Promise((r) => setTimeout(r, 20));
  const second = await t.post("/iphone/go", { p: phone, u: "Second\nhttps://maps.google.com/?q=13.0,77.7" });
  release();
  await first;
  assert.match(second.text, /^Second/);
  const trip = await t.nav(START);
  assert.match(trip.S.at(-1), /Second$/);
});

test("Google's refusals reach the rider in words", async () => {
  let refuse = false;
  const t = setUp({ route: () => (refuse ? Response.json({ error: { message: "API key not valid" } }, { status: 400 }) : new Response(city)) });
  const phone = await t.pair();
  await t.post("/iphone/go", { p: phone, u: PIN });
  refuse = true;
  const before = t.asked.length;
  for (let i = 0; i < 5; i++) assert.deepEqual(await t.nav(START), { t: "err", i: "Google refused the Maps key" });
  assert.equal(t.asked.length, before + 1, "Google isn't asked again at every poll");
});

test("only the paired phone can send places, and wrong codes lock", async () => {
  const t = setUp();
  const phone = await t.pair();
  for (const p of ["", "x", `${phone}0`, `${phone.split(".")[0]}.${"0".repeat(32)}`]) assert.equal((await t.post("/iphone/go", { p, u: PIN })).status, 400);
  for (const u of ["https://evil.example/maps?q=1,1", "http://169.254.169.254/", "https://www.google.com.evil.example/maps?q=1,1", "", "https://www.google.com/maps/@12.9,77.6,15z"]) {
    assert.equal((await t.post("/iphone/go", { p: phone, u })).status, 400, u);
  }
  const wrong = { code: "999999", key: KEY, agree: true };
  const before = t.asked.length;
  for (let i = 0; i < 5; i++) assert.equal((await t.post("/iphone/pair", wrong)).status, 400);
  assert.equal((await t.post("/iphone/pair", wrong)).status, 429);
  assert.equal((await t.post("/iphone/pair", wrong, { "CF-Connecting-IP": "192.0.2.9" })).status, 400, "others aren't locked");
  assert.equal(t.asked.length, before, "Google isn't asked without a right code");
  assert.equal((await t.call("/iphone/nav?k=short")).status, 400);
});

test("the Google key is stored locked, and forgetting deletes everything", async () => {
  const t = setUp();
  const phone = await t.pair();
  const { kept } = [...t.env.WATCHES.all.values()][0].store;
  assert.ok(!JSON.stringify([...kept]).includes(KEY));
  assert.ok(!JSON.stringify([...kept]).includes(phone.split(".")[1]));
  assert.equal((await t.post("/iphone/forget", { p: phone })).status, 200);
  assert.equal(kept.size, 0);
  assert.equal((await t.nav()).t, "pair");
});

test("a trip nobody finished is deleted after 12 hours", async () => {
  const t = setUp();
  const phone = await t.pair();
  await t.nav(START);
  await t.post("/iphone/go", { p: phone, u: PIN });
  const object = [...t.env.WATCHES.all.values()][0];
  assert.ok(object.store.alarm > Date.now() + 11 * 3600_000);
  object.store.kept.get("goal").since -= 13 * 3600_000;
  await object.alarm();
  assert.ok(!object.store.kept.has("goal") && !object.store.kept.has("trip"));
});

test("what Google Maps shares is read as the app does it", () => {
  assert.deepEqual(destination(PIN, null), { lat: 12.9352, lng: 77.6245, name: "Forum" });
  assert.deepEqual(destination("https://www.google.com/maps/dir/Home/MG+Road/@1,2,3z/data=!4m2!1d77.6!2d12.9", "Shared route"), { lat: 12.9, lng: 77.6, name: "MG Road" });
  assert.deepEqual(destination("https://maps.google.com/?q=1435+Broadway"), { address: "1435 Broadway", name: "1435 Broadway" });
  assert.equal(destination("https://www.google.com/maps/@12.9,77.6,15z"), null);
  assert.deepEqual(readShare("Joe's\n1435 Broadway\nhttps://maps.app.goo.gl/abc."), { url: "https://maps.app.goo.gl/abc", name: "Joe's", words: ["Joe's", "1435 Broadway"] });
});

test("the page knows its watch by the cookie, and stops when the watch has another phone", async () => {
  const t = setUp();
  const open = async (phone) => {
    const res = await t.call("/iphone", { headers: phone ? { Cookie: `other=1; navmap=${phone}` } : {} });
    return { html: await res.text(), cookie: res.headers.get("Set-Cookie") };
  };
  assert.match((await open()).html, /const paired = null;/);
  const phone = await t.pair();
  await t.post("/iphone/mode", { p: phone, m: "walk" });
  const mine = await open(phone);
  assert.ok(mine.html.includes(`const paired = {"phone":"${phone}","mode":"walk"};`));
  assert.match(mine.cookie, /Max-Age=34560000/, "kept for as long as the page is used");

  // Another iPhone: the paired watch shows a code when asked, until it's used.
  const { c } = await t.nav({ np: 1 });
  assert.equal((await t.nav()).c, c, "it stays on the watch");
  assert.equal((await t.nav({ np: 0 })).t, "idle", "or is taken away again");
  const again = (await t.nav({ np: 1 })).c;
  const other = await t.post("/iphone/pair", { code: again, key: KEY, agree: true });
  assert.equal(other.status, 200);
  assert.equal((await t.nav()).t, "idle");
  const old = await open(phone);
  assert.match(old.html, /const paired = null;/);
  assert.match(old.cookie, /^navmap=; .*Max-Age=0/);
  assert.equal((await t.post("/iphone/go", { p: phone, u: PIN })).status, 400);
});

test("turns are written in letters the watch has", () => {
  assert.equal(plainLanguage("hi-IN,hi;q=0.9,en;q=0.8"), "en");
  assert.equal(plainLanguage("fr-FR,fr;q=0.9"), "fr-FR");
  assert.equal(plainLanguage(null), "en");
});

// Runs the shortcut as iOS does: the pasted code goes into the first action, what is shared into the request.
async function runShortcut(t, code, shared) {
  const [text, request, notice] = shortcut.WFWorkflowActions.map((a) => a.WFWorkflowActionParameters);
  const [question] = shortcut.WFWorkflowImportQuestions;
  assert.equal(shortcut.WFWorkflowActions[question.ActionIndex].WFWorkflowActionParameters[question.ParameterKey], "", "no one's code is in the file");
  const outputs = { [text.UUID]: code };
  const read = ({ Value: { string, attachmentsByRange = {} } }) =>
    Object.values(attachmentsByRange).reduce((s, from) => s.replace("\ufffc", from.Type === "ExtensionInput" ? shared : outputs[from.OutputUUID]), string);
  const body = Object.fromEntries(request.WFJSONValues.Value.WFDictionaryFieldValueItems.map((f) => [read(f.WFKey), read(f.WFValue)]));
  assert.equal(request.WFHTTPMethod, "POST");
  outputs[request.UUID] = (await t.post(new URL(request.WFURL).pathname, body)).text;
  return read(notice.WFNotificationActionBody);
}

test("the shortcut sends what Google Maps shares, and says how it went", async () => {
  const t = setUp();
  const phone = await t.pair();
  await t.nav(START);
  assert.match(await runShortcut(t, ` ${phone}\n`, "Forum\nhttps://maps.app.goo.gl/abc"), /^Forum: 10\.6 km/);
  assert.equal((await t.nav(START)).t, "trip");
  assert.match(await runShortcut(t, "", PIN), /isn't paired/, "added without pasting the code");
});
