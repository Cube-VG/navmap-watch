// A trip: Google's route turned into what the watch needs to guide on its own, without asking for each turn.

import { decode, encode, lengths, nearest, thin } from "./polyline.js";
import { ARROWS, arrowFor } from "./arrows.js";

// This much of the line goes in full detail: most trips whole, so a watch whose iPhone goes quiet (Garmin Connect left
// idle stops passing requests on) still has every turn.
const NEAR_M = 25_000;
const NEAR_POINTS = 300; // the watch redraws every point each second
const FAR_POINTS = 60; // what is beyond, up to the next turns: only for its length, replaced before it's reached
const BACK_M = 30; // a stretch starts this far behind the rider, so they are on it whatever the GPS says
const THEN_M = 40;
const MIN_TURNS = 2; // always in a stretch, so the turn after the next is there the moment it's needed

// Steps that ask nothing of the rider: Google Maps doesn't announce them as turns either.
const SILENT = new Set(["DEPART", "NAME_CHANGE", "MANEUVER_UNSPECIFIED", undefined]);

export function buildTrip(route, destinationName, language = "en") {
  const steps = (route.legs ?? []).flatMap((leg) => leg.steps ?? []);
  const line = [];
  const turns = [];
  const seconds = (s) => Number.parseFloat(s ?? "0") || 0;
  const planned = steps.reduce((sum, s) => sum + seconds(s.staticDuration), 0);
  // Google gives traffic for the whole route only: spread it over the steps.
  const traffic = planned > 0 && seconds(route.duration) > 0 ? seconds(route.duration) / planned : 1;
  let elapsed = 0;
  for (const step of steps) {
    const points = decode(step.polyline?.encodedPolyline ?? "");
    const joined = line.length > 0 && points[0] === line[line.length - 2] && points[1] === line[line.length - 1];
    const start = joined ? line.length / 2 - 1 : line.length / 2;
    const maneuver = step.navigationInstruction?.maneuver;
    if (start > 0 && !SILENT.has(maneuver)) {
      turns.push({ at: start, arrow: arrowFor(maneuver), text: turnText(step, language), elapsed });
    }
    for (let i = joined ? 2 : 0; i < points.length; i++) line.push(points[i]);
    elapsed += seconds(step.staticDuration) * traffic;
  }
  if (line.length < 4) return null;
  turns.push({ at: line.length / 2 - 1, arrow: "ARRIVE", text: plain(destinationName ?? "") || "Destination", elapsed });
  const along = lengths(line);
  // Turns too close to be read one after the other are told together.
  const texts = turns.map((t, i) => {
    const next = turns[i + 1];
    return next && next.arrow !== "ARRIVE" && along[next.at] - along[t.at] < THEN_M ? both(t, next, language) : t.text;
  });
  turns.forEach((t, i) => (t.text = texts[i]));
  return { line, along, turns, meters: route.distanceMeters ?? 0, seconds: Math.round(elapsed) };
}

// The arrow shows the first turn. Its road is a few metres long, so the words are for the second.
function both(turn, next, language) {
  if (!language.startsWith("en")) return `${turn.text} + ${next.text}`;
  const way = next.arrow.startsWith("UTURN") ? "U-turn" : (next.arrow.match(/_(LEFT|RIGHT)$/)?.[1].toLowerCase() ?? "straight on");
  return /^(turn|slight|sharp|keep|make) /i.test(next.text) || /^U-turn/.test(next.text) ? `Then ${way}` : `Then ${way}: ${next.text}`;
}

// The watch's fonts have Latin letters only (on most models): anything else would show as boxes.
export const plain = (text) => text.replace(/[^\u0020-\u024f\u2010-\u2027\u20ac]+/g, " ").replace(/\s+/g, " ").trim();

// The banner has room for about 22 characters and an arrow that already says left or right, so what the rider looks
// for comes first: "At Sangolli Rayanna Cir, take the 2nd exit onto Sheshadri Rd" is "2nd exit: Sheshadri Rd".
function turnText(step, language) {
  const full = plain((step.navigationInstruction?.instructions ?? "").split("\n")[0]);
  if (!language.startsWith("en")) return full || "Turn";
  const road = (name) => name.split("/")[0].replace(/ \(on the (left|right)\)$/, "").trim();
  const upper = (s) => s[0].toUpperCase() + s.slice(1);
  const exit = full.match(/\btake the (\d+(?:st|nd|rd|th)) exit(?: (?:onto|toward|and stay on|to stay on) (.+))?/i);
  if (exit) return exit[2] ? `${exit[1]} exit: ${road(exit[2])}` : `${exit[1]} exit`;
  const onto = full.match(/ (?:onto|to stay on) (.+)$/i);
  if (onto) return road(onto[1]);
  const toward = full.match(/ toward (.+)$/i);
  if (toward) return `To ${road(toward[1])}`;
  const take = full.match(/^keep (?:left|right) to (take .+)$/i);
  if (take) return upper(take[1]);
  const mark = full.match(/^(make a u-turn|turn (?:left|right)|slight (?:left|right)|sharp (?:left|right)|keep (?:left|right)) (at|after|before) (.+)$/i);
  if (mark) return /u-turn/i.test(mark[1]) ? `U-turn ${mark[2]} ${road(mark[3])}` : upper(`${mark[2]} ${road(mark[3])}`);
  return full || "Turn";
}

/** How far along the trip a position is, or null when it isn't on it. */
export function locate(trip, lat5, lon5, farM) {
  const at = nearest(trip.line, trip.along, lat5, lon5);
  return at.off <= farM ? at.along : null;
}

/**
 * The part of the trip from fromM metres along, for the watch:
 *  P   the line, as an encoded polyline
 *  S   its turns, each "point|arrow|seconds left after it|metres of its leg|seconds of its leg|text". The watch reads
 *      one only when it comes up.
 *  A   the arrows those turns use, unless the watch has them built in: they are half of a trip's bytes
 *  m0  metres along the trip where it starts, tol how far the thinned line may be off, end 1 when it reaches the end
 */
export function stretch(trip, fromM, arrows = true) {
  const { line, along, turns } = trip;
  const last = along.length - 1;
  let first = 0;
  while (first < last - 1 && along[first + 1] <= fromM - BACK_M) first++;
  const ahead = turns.filter((t) => t.at > first && along[t.at] > fromM - 5);
  let near = first + 1;
  while (near < last && along[near] - along[first] < NEAR_M) near++;
  const end = Math.max(near, ahead[Math.min(MIN_TURNS, ahead.length) - 1]?.at ?? last);
  const shown = ahead.filter((t) => t.at <= end);

  const kept = thinned(line, first, near, shown, NEAR_POINTS, 2);
  const far = end > near ? thinned(line, near, end, shown, FAR_POINTS, 10) : { points: [], tol: 0 };
  const points = [...new Set([...kept.points, ...far.points])];
  const flat = points.flatMap((p) => [line[2 * p], line[2 * p + 1]]);
  const place = new Map(points.map((p, i) => [p, i]));

  const S = shown.map((t) => {
    const k = turns.indexOf(t);
    const before = k > 0 ? turns[k - 1] : { at: 0, elapsed: 0 };
    const legM = Math.round(along[t.at] - along[before.at]);
    return [place.get(t.at), t.arrow, Math.round(trip.seconds - t.elapsed), legM, Math.round(t.elapsed - before.elapsed), t.text].join("|");
  });
  const A = arrows ? { A: Object.fromEntries(shown.map((t) => [t.arrow, ARROWS[t.arrow]])) } : {};
  return { m0: Math.round(along[first]), tol: Math.round(kept.tol), end: end === last ? 1 : 0, P: encode(flat), S, ...A };
}

// Thinned until it fits, but never without the points where the turns are.
function thinned(line, first, last, turns, most, tolM) {
  const fixed = [first, ...turns.map((t) => t.at).filter((p) => p > first && p < last), last];
  for (let tol = tolM; ; tol *= 1.6) {
    const keep = new Set();
    for (let i = 1; i < fixed.length; i++) thin(line, fixed[i - 1], fixed[i], tol, keep);
    if (keep.size <= Math.max(most, fixed.length + 1) || tol > 5000) return { points: [...keep].sort((a, b) => a - b), tol };
  }
}
