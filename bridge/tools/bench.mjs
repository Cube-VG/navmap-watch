// How long the server's own work takes for one trip: node tools/bench.mjs
import { readFileSync } from "node:fs";
import { buildTrip, stretch } from "../src/trip.js";

for (const name of ["walk", "city", "long"]) {
  const text = readFileSync(new URL(`../test/fixtures/${name}.json`, import.meta.url), "utf8");
  const times = [];
  let bytes = 0;
  for (let i = 0; i < 300; i++) {
    const t0 = performance.now();
    bytes = JSON.stringify(stretch(buildTrip(JSON.parse(text).routes[0], "Test"), 0)).length;
    times.push(performance.now() - t0);
  }
  const first = times[0];
  times.sort((a, b) => a - b);
  console.log(`${name}: first ${first.toFixed(2)} ms, usual ${times[150].toFixed(2)} ms, slowest 1% ${times[297].toFixed(2)} ms, answer ${bytes} bytes`);
}
