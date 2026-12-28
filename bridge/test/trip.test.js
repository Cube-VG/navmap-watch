import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ARROWS, arrowFor } from "../src/arrows.js";
import { decode, encode, lengths, nearest } from "../src/polyline.js";
import { buildTrip, locate, stretch } from "../src/trip.js";

const google = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")).routes[0];
const trips = Object.fromEntries(["walk", "city", "long"].map((n) => [n, buildTrip(google(n), "The place")]));

test("lines and arrows are in the format the watch reads (tools/navcodec.py is the spec)", () => {
  const flat = [1297670, 7757130, 1297671, 7757130, 1290000, 7760000, -3385678, -15120999];
  const python = (code) => execFileSync("python3", ["-c", `import sys; sys.path.insert(0, sys.argv[1]); from navcodec import *; ${code}`, new URL("../../tools", import.meta.url).pathname], { encoding: "utf8" }).trim();
  assert.equal(encode(flat), python(`print(route_encode([${flat}]))`));
  assert.deepEqual(decode(encode(flat)), flat);
  for (const [name, text] of Object.entries(ARROWS)) {
    const rects = JSON.parse(python(`print(arrow_rects(${JSON.stringify(text)}))`));
    assert.ok(rects.length >= 4, name);
    for (let i = 0; i < rects.length; i += 4) assert.ok(rects[i] >= 0 && rects[i] + rects[i + 2] <= 72 && rects[i + 1] + rects[i + 3] <= 72, name);
  }
});

test("every maneuver Google has gets its own side's arrow", () => {
  for (const m of ["TURN_LEFT", "TURN_SLIGHT_LEFT", "TURN_SHARP_LEFT", "UTURN_LEFT", "RAMP_LEFT", "FORK_LEFT", "ROUNDABOUT_LEFT"]) assert.match(arrowFor(m), /_LEFT$/);
  assert.equal(arrowFor("TURN_SHARP_RIGHT"), "SHARP_RIGHT");
  assert.equal(arrowFor("FERRY_TRAIN"), "FERRY");
  assert.equal(arrowFor("SOMETHING_NEW"), "STRAIGHT");
});

test("a trip is as long as Google says, and its turns are in order", () => {
  for (const [name, trip] of Object.entries(trips)) {
    assert.ok(Math.abs(trip.along.at(-1) / trip.meters - 1) < 0.01, `${name}: ${trip.along.at(-1)} against ${trip.meters}`);
    for (let i = 1; i < trip.turns.length; i++) assert.ok(trip.turns[i].at >= trip.turns[i - 1].at && trip.turns[i].elapsed >= trip.turns[i - 1].elapsed);
    assert.equal(trip.turns.at(-1).arrow, "ARRIVE");
    assert.ok(Math.abs(trip.seconds - Number.parseFloat(google(name).duration)) <= 1);
    assert.ok(trip.turns.every((t) => t.text && !t.text.includes("\n")));
  }
});

test("anywhere on a trip, the stretch has the right next turn, small enough for Bluetooth", () => {
  for (const [name, trip] of Object.entries(trips)) {
    const total = trip.along.at(-1);
    for (let k = 0; k <= 200; k++) {
      const m = (total * k) / 200;
      const s = stretch(trip, m);
      const flat = decode(s.P);
      const along = lengths(flat);
      const next = trip.turns.find((t) => trip.along[t.at] > m - 5) ?? trip.turns.at(-1);
      const [at, arrow, left, , , text] = s.S[0].split("|");
      const where = `${name} at ${Math.round(m)} m`;
      // The same turn, or one at the same spot.
      const first = trip.turns.find((t) => t.arrow === arrow && t.text === text && Math.abs(trip.along[t.at] - trip.along[next.at]) < 6);
      assert.ok(first, `${where}: ${s.S[0]} instead of ${next.text}`);
      // As far off as it really is, though the line was thinned.
      const real = trip.along[next.at] - m;
      const told = s.m0 + along[Number(at)] - m;
      assert.ok(Math.abs(told - real) < 15 + real * 0.01, `${where}: ${told} m instead of ${real}`);
      assert.ok(Number(left) >= 0 && Number(left) <= trip.seconds);
      assert.ok(s.S.length >= Math.min(2, trip.turns.filter((t) => trip.along[t.at] > m).length), where);
      assert.ok(flat.length / 2 <= 380 && JSON.stringify(s).length < 9000, `${where}: ${flat.length / 2} points`);
      assert.ok(s.S.every((t) => ARROWS[t.split("|")[1]] === s.A[t.split("|")[1]]));
    }
    assert.equal(stretch(trip, total).end, 1);
  }
});

test("the thinned line stays on the road", () => {
  const trip = trips.long;
  for (const m of [0, 20_000, 200_000, 340_000]) {
    const s = stretch(trip, m);
    const flat = decode(s.P);
    const along = lengths(flat);
    for (let i = 0; i < trip.along.length; i++) {
      if (trip.along[i] < m || trip.along[i] > m + 14_000) continue;
      assert.ok(nearest(flat, along, trip.line[2 * i], trip.line[2 * i + 1]).off <= s.tol + 2);
    }
  }
});

test("locate finds the rider on the trip, and not off it", () => {
  const { line, along } = trips.city;
  assert.ok(Math.abs(locate(trips.city, line[200], line[201], 50) - along[100]) < 30);
  assert.equal(locate(trips.city, line[200] + 5000, line[201] + 5000, 50), null);
});

test("the banner's few words are the ones that matter", () => {
  const said = (instructions, language) => {
    const step = (maneuver, line, text) => ({ staticDuration: "9s", polyline: { encodedPolyline: encode(line) }, navigationInstruction: { maneuver, instructions: text } });
    return buildTrip({ legs: [{ steps: [step("DEPART", [0, 0, 100, 0], "Head north"), step("TURN_LEFT", [100, 0, 100, 100], instructions)] }] }, "फ़ोरम", language).turns.map((t) => t.text);
  };
  for (const [google, watch] of [
    ["At Sangolli Rayanna Cir, take the 2nd exit onto Sheshadri Rd", "2nd exit: Sheshadri Rd"],
    ["At the roundabout, take the 1st exit", "1st exit"],
    ["Turn right onto Langford Rd\nPass by the bank (on the left)", "Langford Rd"],
    ["Turn left onto 20th Main Rd/80 Feet Rd/Ganapathi Temple Rd", "20th Main Rd"],
    ["Slight right to stay on Sheshadri Rd", "Sheshadri Rd"],
    ["Slight left after Corporation Bank (on the left)", "After Corporation Bank"],
    ["Make a U-turn at 8th Main Rd", "U-turn at 8th Main Rd"],
    ["Keep left to continue toward Hosur", "To Hosur"],
    ["Keep right to take the flyover", "Take the flyover"],
    ["Turn left", "Turn left"],
    ["", "Turn"],
  ]) {
    assert.deepEqual(said(google), [watch, "Destination"]);
  }
  assert.equal(said("Tourner à gauche sur Rue de l’Église", "fr")[0], "Tourner à gauche sur Rue de l’Église");
});

test("two turns within a few metres are told together", () => {
  const step = (maneuver, line, text) => ({ staticDuration: "9s", polyline: { encodedPolyline: encode(line) }, navigationInstruction: { maneuver, instructions: text } });
  const steps = [step("DEPART", [0, 0, 100, 0], "Head north"), step("TURN_RIGHT", [100, 0, 100, 15], "Turn right onto Malcha Marg"), step("TURN_LEFT", [100, 15, 300, 15], "Turn left onto Sardar Patel Marg"), step("TURN_LEFT", [300, 15, 300, 0], "Turn left"), step("TURN_RIGHT", [300, 0, 500, 0], "Turn right")];
  assert.deepEqual(buildTrip({ legs: [{ steps }] }, "Goal").turns.map((t) => t.text), ["Then left: Sardar Patel Marg", "Sardar Patel Marg", "Then right", "Turn right", "Goal"]);
});
