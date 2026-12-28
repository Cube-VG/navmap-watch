// The cloud bridge on this computer, for the watch simulator (tools/build-watch.sh fr165 --sim asks it on port 18166).
//   node tools/dev.mjs          Google is real: pair with a real key
//   node tools/dev.mjs --fake   Google is made up: any route is 150 m ahead, right, 150 m, left, 150 m. Pairs by itself,
//                               and sends a place as soon as the watch has said where it is.
// Everything is kept in memory: restarting forgets the pairing.
import { createServer } from "node:http";
import worker, { Code, Watch } from "../src/index.js";
import { encode } from "../src/polyline.js";
import { fakeEnv } from "../test/fake.js";

const PORT = 18166;
const fake = process.argv.includes("--fake");
const KEY = `AIza${"x".repeat(35)}`;
const env = fakeEnv({ Watch, Code });
const real = globalThis.fetch;

function madeUp(body) {
  const { latLng, heading = 0 } = body.origin.location;
  const steps = [];
  let at = [Math.round(latLng.latitude * 1e5), Math.round(latLng.longitude * 1e5)];
  for (const [maneuver, instructions, turn] of [["DEPART", "Head on", 0], ["TURN_RIGHT", "Turn right onto Test Street", 90], ["TURN_LEFT", "Turn left onto Sample Avenue", 0]]) {
    const a = ((heading + turn) * Math.PI) / 180;
    const to = [at[0] + Math.round(135 * Math.cos(a)), at[1] + Math.round((135 * Math.sin(a)) / Math.cos((latLng.latitude * Math.PI) / 180))];
    steps.push({ staticDuration: "17s", polyline: { encodedPolyline: encode([...at, ...to]) }, navigationInstruction: { maneuver, instructions } });
    at = to;
  }
  return Response.json({ routes: [{ distanceMeters: 450, duration: "51s", legs: [{ steps }] }] });
}
if (fake) {
  globalThis.fetch = async (url, init) =>
    String(url).startsWith("https://routes.") ? madeUp(JSON.parse(init.body)) : String(url).startsWith("https://maps.googleapis") ? new Response("") : real(url, init);
}

const call = (method, path, body) => worker.fetch(new Request(`http://localhost${path}`, { method, body }), env);
let phone = null;
createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const t0 = performance.now();
  const answer = await call(req.method, req.url, req.method === "GET" ? undefined : Buffer.concat(chunks));
  const text = await answer.text();
  const url = new URL(req.url, "http://localhost");
  for (const k of ["k", "kf"]) url.searchParams.delete(k);
  console.log(`${new Date().toISOString().slice(11, 23)} ${req.method} ${url.pathname}${url.search} -> ${answer.status} ${text.length} B in ${(performance.now() - t0).toFixed(1)} ms ${text.slice(0, 70).replace(/AIza[\w-]+/, "<key>")}`);
  res.writeHead(answer.status, Object.fromEntries(answer.headers));
  res.end(text);
  if (!fake || url.pathname !== "/iphone/nav") return;
  const said = JSON.parse(text);
  if (said.t === "pair") phone = (await call("POST", "/iphone/pair", JSON.stringify({ code: said.c, key: KEY, agree: true }))).headers.get("Set-Cookie").match(/navmap=([^;]+)/)[1];
  else if (said.t === "idle" && url.searchParams.has("la") && phone) {
    const sent = await (await call("POST", "/iphone/go", JSON.stringify({ p: phone, u: "Test Café\nhttps://maps.google.com/?q=1,1" }))).text();
    console.log(`${new Date().toISOString().slice(11, 23)} shared from the phone: ${sent}`);
    phone = null;
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Cloud bridge on http://127.0.0.1:${PORT}${fake ? ", with a made-up Google" : ""}`));
